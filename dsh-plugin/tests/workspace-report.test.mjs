import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { beforeEach } from "node:test";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-report-"));
process.env.IM_STANDIN_DIR = TMP;

const {
  watchTask,
  noteDelivered,
  watchTaskReports,
  sweepPending,
  pendingCount,
  _reset,
} = await import("../lib/workspace-report.js");
const { SESSION_SEND_TOOL, setSessionLinkController } =
  await import("../lib/session-link.js");

function fakeCtx() {
  const handlers = [];
  return {
    on(type, fn) {
      handlers.push(fn);
      return () => {
        const i = handlers.indexOf(fn);
        if (i >= 0) handlers.splice(i, 1);
      };
    },
    emit(session, event) {
      for (const fn of [...handlers]) fn(session, event);
    },
    get size() { return handlers.length; },
  };
}

function dutyAgent(id = "session-duty") {
  return {
    id,
    status: "idle",
    steered: [],
    steer(message) {
      this.steered.push(message);
      this.status = "running";
    },
  };
}

function providerOf(agent) {
  return async () => ({
    turns: {
      sessionController: {
        async resolveAgent(id) {
          return id === agent.id ? { agent } : { error: { code: "not_found" } };
        },
      },
    },
  });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function auditRows() {
  const file = path.join(TMP, "logs", "workspace.jsonl");
  try {
    return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
  } catch {
    return [];
  }
}

function watch(sid = "session-task", extra = {}) {
  watchTask({
    taskSessionId: sid,
    agentId: extra.agentId || sid,
    dutySessionId: "session-duty",
    workspace: { id: "w1", title: "某个项目", path: "/tmp/some-project" },
  });
}

beforeEach(() => {
  _reset();
  try { fs.rmSync(path.join(TMP, "logs", "workspace.jsonl")); } catch { /* 首次没有 */ }
});

test("turn/end without a report sends one notice to the duty session", async () => {
  const duty = dutyAgent();
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, providerOf(duty));
  try {
    watch();
    ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    await flush();
    assert.equal(duty.steered.length, 1);
    const text = duty.steered[0].content[0].text;
    assert.match(text, /【跨工作区任务未回报】/);
    assert.match(text, /session-task/);
    assert.match(text, /某个项目 · \/tmp\/some-project/);
    assert.match(text, /session_send/);
    assert.match(text, /插件自动提醒/);
    assert.equal(duty.steered[0].source.kind, "agent-message");
    assert.equal(duty.steered[0].source.senderSessionId, "session-task");

    const rows = auditRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].event, "report_missing");
    assert.equal(rows[0].trigger, "turn_end");
    assert.equal(rows[0].ok, true);
    assert.ok(!JSON.stringify(rows).includes("【跨工作区任务未回报】"), "审计不记提醒正文");
  } finally {
    off();
  }
});

test("a report from the task session clears the pending notice", async () => {
  const duty = dutyAgent();
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, providerOf(duty));
  try {
    watch();
    assert.equal(noteDelivered("session-task", "session-duty"), true);
    assert.equal(pendingCount(), 0);
    ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    await flush();
    assert.equal(duty.steered.length, 0);
  } finally {
    off();
  }
});

test("only one notice per pending task, however many turns end", async () => {
  const duty = dutyAgent();
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, providerOf(duty));
  try {
    watch();
    ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    await flush();
    assert.equal(duty.steered.length, 1);
  } finally {
    off();
  }
});

test("a delivery to another session is not a report", async () => {
  watch();
  assert.equal(noteDelivered("session-task", "session-other"), false);
  assert.equal(pendingCount(), 1);
});

test("the agent id alias is accepted as the sender", async () => {
  watch("session-task", { agentId: "agent-task" });
  assert.equal(noteDelivered("agent-task", "session-duty"), true);
  assert.equal(pendingCount(), 0);
});

test("turn/end of an unrelated session is ignored", async () => {
  const duty = dutyAgent();
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, providerOf(duty));
  try {
    watch();
    ctx.emit({ id: "session-other" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    ctx.emit({ id: "session-task" }, { type: "user/message" });
    await flush();
    assert.equal(duty.steered.length, 0);
  } finally {
    off();
  }
});

test("a task still silent after two hours gets one timeout notice", async () => {
  const duty = dutyAgent();
  watch();
  sweepPending(providerOf(duty), Date.now() + 3 * 60 * 60_000);
  await flush();
  assert.equal(duty.steered.length, 1);
  assert.match(duty.steered[0].content[0].text, /2 小时/);
  sweepPending(providerOf(duty), Date.now() + 4 * 60 * 60_000);
  await flush();
  assert.equal(duty.steered.length, 1);
  assert.equal(auditRows()[0].trigger, "timeout");
});

test("a fresh pending task is not announced by the sweep", async () => {
  const duty = dutyAgent();
  watch();
  sweepPending(providerOf(duty), Date.now() + 60_000);
  await flush();
  assert.equal(duty.steered.length, 0);
});

test("an undeliverable notice drops the pending entry and records the failure", async () => {
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, async () => ({
    turns: { sessionController: { async resolveAgent() { return { error: { code: "not_found" } }; } } },
  }));
  try {
    watch();
    ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
    await flush();
    assert.equal(pendingCount(), 0);
    const rows = auditRows();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ok, false);
    assert.equal(rows[0].reason, "not_found");
  } finally {
    off();
  }
});

test("disposing the watcher unsubscribes and clears pending", async () => {
  const duty = dutyAgent();
  const ctx = fakeCtx();
  const off = watchTaskReports(ctx, providerOf(duty));
  watch();
  assert.equal(ctx.size, 1);
  off();
  assert.equal(ctx.size, 0);
  assert.equal(pendingCount(), 0);
  ctx.emit({ id: "session-task" }, { type: "turn/end", data: { reason: { kind: "completed" } } });
  await flush();
  assert.equal(duty.steered.length, 0);
});

test("session_send from the task session clears the pending notice", async () => {
  const duty = dutyAgent();
  setSessionLinkController({
    async resolveAgent(id) {
      return id === duty.id ? { agent: duty } : { error: { code: "not_found" } };
    },
  });
  watch();
  const res = await SESSION_SEND_TOOL.execute(
    { sessionId: "session-duty", text: "改完了，结论如下" },
    { agent: { id: "session-task" } },
  );
  assert.equal(res.ok, true);
  assert.equal(pendingCount(), 0);
  assert.equal(duty.steered.length, 1);
  setSessionLinkController(null);
});
