import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// workspaces.js 在导入时读 DSH_HOME，先改环境再动态载入被测模块。
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-tool-"));
process.env.IM_STANDIN_DIR = TMP;
process.env.DSH_HOME = path.join(TMP, "dsh");
fs.mkdirSync(path.join(process.env.DSH_HOME, "storages"), { recursive: true });
const ROOT = path.join(TMP, "ws");
fs.mkdirSync(ROOT, { recursive: true });

const {
  WORKSPACE_LIST_TOOL,
  WORKSPACE_OPEN_TOOL,
  registerWorkspaceTools,
  resolveWorkspaceRow,
} = await import("../lib/workspace-tool.js");
const { pendingCount, _reset: resetPending } = await import("../lib/workspace-report.js");

function mkdir(name) {
  const p = path.join(ROOT, name);
  fs.mkdirSync(p, { recursive: true });
  return fs.realpathSync(p);
}

function row(id, title, dir, envId = `env-${id}`) {
  return { id, title, defaultEnvironmentId: envId, sessionIds: [], _dir: dir };
}

function fakeController() {
  const agent = {
    id: "session-task",
    status: "idle",
    session: { header: { cwd: "" } },
    steered: [],
    steer(message) { this.steered.push(message); },
  };
  return {
    agent,
    created: [],
    async create(req) { this.created.push(req); return { sessionId: "session-task" }; },
    async resolveAgent(id) {
      return id === "session-task" ? { agent } : { error: { code: "not-found" } };
    },
  };
}

const DUTY = {
  platform: "feishu",
  chat_id: "oc_duty",
  name: "客户群",
  kind: "group",
  dsh_session: "session-duty",
};

function setup({ rows, missingEnvs = [], controller = fakeController(), chat = DUTY } = {}) {
  const envDirs = new Map(rows.map((w) => [w.defaultEnvironmentId, w._dir]));
  for (const id of missingEnvs) envDirs.delete(id);
  const app = {
    state: { listChats: () => (chat ? [chat] : []) },
    turns: {
      registry: {
        list: () => rows,
        environments: {
          mainDirectory(id) {
            if (!envDirs.has(id)) throw new Error(`no environment ${id}`);
            return envDirs.get(id);
          },
        },
        resolveByPath: async (p) => {
          const hit = rows.find((w) => {
            if (!envDirs.has(w.defaultEnvironmentId)) return false;
            try { return fs.realpathSync(envDirs.get(w.defaultEnvironmentId)) === fs.realpathSync(p); } catch { return false; }
          });
          return hit ? { ...hit, attachSession: async () => {} } : undefined;
        },
      },
      sessionController: controller,
    },
  };
  const registered = [];
  registerWorkspaceTools({
    register(tool) { registered.push(tool); return () => {}; },
  }, async () => app);
  return { app, controller, registered };
}

const exec = (id, cwd = "/elsewhere") => ({ agent: { id, session: { header: { cwd } } } });

function auditRows() {
  const file = path.join(TMP, "logs", "workspace.jsonl");
  try {
    return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
  } catch {
    return [];
  }
}

test("workspace_list reports registered workspaces and the current one", async () => {
  const alpha = mkdir("alpha");
  const beta = mkdir("beta");
  setup({ rows: [row("w1", "alpha", alpha), row("w2", "beta", beta)] });

  const res = await WORKSPACE_LIST_TOOL.execute({}, exec("session-somewhere", alpha));
  assert.equal(res.ok, true);
  assert.equal(res.current.registered, true);
  assert.equal(res.current.title, "alpha");
  assert.equal(res.workspaces.length, 2);
  assert.deepEqual(res.workspaces.map((w) => w.title), ["alpha", "beta"]);
  assert.equal(res.truncated, false);

  const blocks = WORKSPACE_LIST_TOOL.output.render({}, res);
  assert.ok(Array.isArray(blocks));
  assert.equal(blocks[0].type, "text");
  assert.equal(blocks[0].text.split("\n")[0], `当前会话工作区：alpha（${alpha}）`);
  assert.doesNotMatch(blocks[0].text, /undefined/);
});

test("workspace_open creates a task session and steers the brief", async () => {
  resetPending();
  const proj = mkdir("project");
  const { controller } = setup({ rows: [row("w1", "project", proj)] });

  const res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "project", task: "把登录页的文案改掉，跑一次单测" },
    exec("session-duty", "/some/other/dir"),
  );
  assert.equal(res.ok, true);
  assert.equal(res.session_id, "session-task");
  assert.equal(pendingCount(), 1, "开完任务会话要登记「待回报」");
  assert.equal(res.workspace.path, proj);
  assert.equal(res.cross_workspace, true);
  assert.equal(controller.created[0].workspaceId, "w1");
  assert.equal(controller.agent.steered.length, 1);

  const message = controller.agent.steered[0];
  const text = message.content[0].text;
  assert.equal(message.source.kind, "agent-message");
  assert.equal(message.source.senderSessionId, "session-duty");
  assert.match(text, /把登录页的文案改掉/);
  assert.match(text, /只改这个工作区/);
  assert.match(text, /session_send/);
  assert.match(text, /oc_duty/, "任务消息要带上值守会话");
  assert.doesNotMatch(text, /本人已同意/, "插件不替本人背书，只说明任务由值守会话发起");

  const blocks = WORKSPACE_OPEN_TOOL.output.render({}, res);
  assert.ok(Array.isArray(blocks));
  assert.match(blocks[0].text, /已开任务会话/);

  const rows = auditRows();
  assert.ok(rows.some((r) => r.ok === true && r.workspace_id === "w1"));
  assert.ok(!JSON.stringify(rows).includes("把登录页的文案改掉"), "审计不记任务正文");
});

test("workspace_open resolves by absolute path and allows any session", async () => {
  resetPending();
  const proj = mkdir("by-path");
  const { controller } = setup({ rows: [row("w9", "by-path", proj)] });

  const res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: proj, task: "改个配置" },
    exec("session-duty", "/elsewhere"),
  );
  assert.equal(res.ok, true);
  assert.equal(controller.created[0].workspaceId, "w9");

  // 有值守会话绑在别的 session 上，也不挡普通会话。
  const other = fakeController();
  setup({ rows: [row("w9", "by-path", proj)], controller: other });
  const plain = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "by-path", task: "改个配置" },
    exec("session-not-duty"),
  );
  assert.equal(plain.ok, true);
  assert.equal(other.created[0].workspaceId, "w9");
  const text = other.agent.steered[0].content[0].text;
  assert.match(text, /来自 DSH 会话 session-not-duty/);
  assert.doesNotMatch(text, /值守会话/, "普通会话的简报不带值守会话上下文");

  // 连 IM 值守会话都没有的宿主，照样能开。
  const solo = fakeController();
  setup({ rows: [row("w9", "by-path", proj)], controller: solo, chat: null });
  const bare = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "by-path", task: "改个配置" },
    exec("session-plain"),
  );
  assert.equal(bare.ok, true);
  assert.doesNotMatch(solo.agent.steered[0].content[0].text, /oc_duty/);

  // 没有 session id 的调用方仍拒绝：审计与回报都需要一个来源。
  const noId = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "by-path", task: "改个配置" },
    { agent: { session: { header: { cwd: "/elsewhere" } } } },
  );
  assert.equal(noId.reason, "no_sender");
});

test("workspace_open refuses ambiguous, unregistered, missing and oversized requests", async () => {
  const a = mkdir("dup-a");
  const b = mkdir("dup-b");
  const gone = path.join(TMP, "gone-missing");
  const controller = fakeController();
  setup({
    rows: [row("w1", "dup", a), row("w2", "dup", b), row("w3", "gone", gone)],
    controller,
  });

  let res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "dup", task: "t" }, exec("session-refuse"),
  );
  assert.equal(res.reason, "ambiguous");
  assert.equal(res.candidates.length, 2);

  res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "没有这个", task: "t" }, exec("session-refuse"),
  );
  assert.equal(res.reason, "not_registered");

  res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "gone", task: "t" }, exec("session-refuse"),
  );
  assert.equal(res.reason, "missing");

  res = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "dup", task: "x".repeat(4001) }, exec("session-refuse"),
  );
  assert.equal(res.reason, "too_long");

  assert.equal(controller.created.length, 0, "拒绝时不创建会话");
});

test("workspace_open rate limits the same caller session", async () => {
  const proj = mkdir("rate");
  const controller = fakeController();
  setup({
    rows: [row("w1", "rate", proj)],
    controller,
    chat: { ...DUTY, dsh_session: "session-rate" },
  });

  for (let i = 0; i < 5; i += 1) {
    const ok = await WORKSPACE_OPEN_TOOL.execute(
      { workspace: "rate", task: `第 ${i} 件` }, exec("session-rate"),
    );
    assert.equal(ok.ok, true);
  }
  const sixth = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "rate", task: "第 6 件" }, exec("session-rate"),
  );
  assert.equal(sixth.reason, "rate_limited");
  assert.equal(controller.created.length, 5);

  // 限流按调用方各自的额度算：另一个普通会话不受影响。
  const other = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "rate", task: "别的会话" }, exec("session-other"),
  );
  assert.equal(other.ok, true);
});

test("resolveWorkspaceRow prefers exact id/title and never guesses", () => {
  const rows = [
    { id: "a", title: "Alpha", path: "/w/alpha" },
    { id: "b", title: "Beta", path: "/w/beta" },
    { id: "c", title: "Beta", path: "/w/beta-2" },
  ];
  assert.equal(resolveWorkspaceRow(rows, "a").workspace.id, "a");
  assert.equal(resolveWorkspaceRow(rows, "Alpha").workspace.id, "a");
  assert.equal(resolveWorkspaceRow(rows, "beta").ok, false);
  assert.equal(resolveWorkspaceRow(rows, "beta").reason, "ambiguous");
  assert.equal(resolveWorkspaceRow(rows, "zzz").reason, "not_registered");
  assert.equal(resolveWorkspaceRow(rows, "").reason, "bad_request");
  // 绝对路径不退回标题子串：不存在的目录直接 not_registered，不撞到同名 Alpha。
  assert.equal(resolveWorkspaceRow(rows, "/w/Alpha").reason, "not_registered");
});

test("0.4 Workspace without path/status uses environments.mainDirectory for list and open", async () => {
  const alpha = mkdir("v3-tool-alpha");
  const beta = mkdir("v3-tool-beta");
  const rows = [row("w04a", "alpha04", alpha), row("w04b", "beta04", beta)];
  const { controller } = setup({ rows });

  const listed = await WORKSPACE_LIST_TOOL.execute({}, exec("session-04-list", beta));
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.workspaces.map((w) => w.path), [alpha, beta]);
  assert.ok(listed.workspaces.every((w) => w.exists === true));
  assert.equal(listed.current.registered, true);
  assert.equal(listed.current.title, "beta04");
  assert.equal(listed.current.id, "w04b");

  resetPending();
  const opened = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "alpha04", task: "在 0.4 工作区里改一处文案" },
    exec("session-04-open", beta),
  );
  assert.equal(opened.ok, true, JSON.stringify(opened));
  assert.equal(opened.workspace.path, alpha);
  assert.equal(controller.created.length, 1);
  assert.deepEqual(controller.created[0], { workspaceId: "w04a" });
  assert.equal(controller.agent.steered.length, 1);
});

test("0.4 Workspace mainDirectory failure or missing directory never yields empty-path create", async () => {
  const beta = mkdir("v3-tool-beta-exists");
  const gonePath = path.join(TMP, "v3-gone-dir");
  const rows = [
    row("w04gone", "gone04", gonePath),
    row("w04broken", "broken04", "", "env-broken"),
    row("w04ok", "ok04", beta),
  ];
  // env-broken 故意不在表里，触发 mainDirectory 抛错
  const { controller } = setup({ rows, missingEnvs: ["env-broken"] });

  const listed = await WORKSPACE_LIST_TOOL.execute({}, exec("session-04-gone-list", beta));
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.workspaces.map((w) => w.id), ["w04gone", "w04ok"]);
  const goneRow = listed.workspaces.find((w) => w.id === "w04gone");
  assert.equal(goneRow.path, gonePath);
  assert.equal(goneRow.exists, false);

  const miss = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "gone04", task: "t" }, exec("session-04-gone-open"),
  );
  assert.equal(miss.ok, false);
  assert.equal(miss.reason, "missing");
  const broken = await WORKSPACE_OPEN_TOOL.execute(
    { workspace: "broken04", task: "t" }, exec("session-04-broken-open"),
  );
  assert.equal(broken.ok, false);
  assert.equal(broken.reason, "not_registered");
  assert.equal(controller.created.length, 0);
});
