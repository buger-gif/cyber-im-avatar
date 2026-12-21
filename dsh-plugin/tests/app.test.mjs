import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { State } from "../lib/state.js";
import { Profiles } from "../lib/profiles.js";
import { App } from "../lib/app.js";
import { TurnLog } from "../lib/turn-log.js";
import { watchViaTool } from "../lib/watch-tool.js";
import * as workspaces from "../lib/workspaces.js";

function msg(id, epoch, extra = {}) {
  return {
    msg_id: id, sender_id: "ou_other", sender_name: "客户",
    content: `正文-${id}`, ts: `t-${epoch}`, ts_epoch: epoch,
    kind: "dm", state: "new", ...extra,
  };
}

function makeApp({ open } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-app-"));
  const state = new State(dir);
  state.load();
  const profiles = new Profiles(dir);
  const turnLog = new TurnLog(dir);
  const calls = { send: [], wake: [], open: [], cancel: [], cancelReasons: [], poll: [], fetchThread: [] };
  const turns = {
    hostReady: () => true,
    isActive: () => false,
    busy: () => false,
    snapshot: () => ({}),
    async wake(chat) { calls.wake.push(chat.chat_id); return { ok: true, turn_id: "turn-1" }; },
    async open(chat) {
      calls.open.push(chat.chat_id);
      const r = open ? await open(chat) : null;
      return r || { ok: true, started: true };
    },
    cancel(platform, chatId, reason) {
      calls.cancel.push(chatId);
      calls.cancelReasons.push(reason || "");
      return false;
    },
  };
  const im = {
    adapter: () => ({
      async sendText(chatId, text) { calls.send.push({ chatId, text }); return { ok: true, message_id: "om_sent" }; },
      async search(q) { return { ok: true, items: [{ id: "oc_x", name: q }] }; },
      async searchChats(q) { return { ok: true, items: [{ chat_id: "oc_g", name: q, kind: "group" }] }; },
      async fetchMessages() { return { ok: true, messages: [] }; },
      async whoami() { return { ok: true, self_id: "ou_me", name: "我" }; },
      async listChats() { return { ok: true, items: [] }; },
    }),
  };
  const poller = {
    identity: { feishu: { ok: true, self_id: "ou_me", name: "我" } },
    errors: [],
    cycles: 3,
    started: true,
    lastCycleAt: 120,
    lastCycleMs: 12,
    async status() {
      return {
        running: true, paused: false, cycles: 3, last_cycle_at: 120, last_cycle_ms: 12,
        counts: state.counts(), platforms: [], errors: [], dsh: { configured: true },
        instances: [], turns: {}, poll: this.pollInfo(),
      };
    },
    pollInfo() {
      return { interval_min: 10, interval_sec: 600, last_result: { at: 1, chats: 1, new: 0, targets: 1 }, timer_group: 0 };
    },
    reload() {},
    turnInfo() { return { state: "idle", since: 0, last_ok: null, last_reason: "", last_at: 0 }; },
    canMention(platform) { return platform !== "wecom"; },
    candidates() { return []; },
    dutyCfg() { return state.data.config.duty; },
    dutyInfo() {
      const items = state.listChats().filter((c) => c.duty && c.duty.state !== "none");
      return {
        ok: true, enabled: true,
        counts: { queued: 0, triaging: 0, trial: 0, failed: 0, ignore: 0, watch: 0,
          quota_used: 0, quota_max: 20, watch_groups: 0, watch_max: 20 },
        desk: { session_id: "", workspace: path.join(dir, "duty"), session_turns: 0,
          session_max_turns: 20, last_turn: { ok: null, reason: "", at: 0 }, last_error: "",
          baseline_at: 0, last_sweep_at: 0 },
        items: items.map((c) => ({ platform: c.platform, chat_id: c.chat_id, name: c.name,
          kind: c.kind, watching: !!c.watching, pending: 0, duty: { ...c.duty } })),
      };
    },
    async pollChat(platform, chatId, opts = {}) {
      calls.poll.push({ platform, chatId, opts });
      return { fetched: true, new: 0, woke: false, items: [] };
    },
    async fetchThread() {
      calls.fetchThread.push(1);
      return {
        ok: true,
        items: [
          { msg_id: "m2", sender_id: "ou_other", sender_name: "客户", content: "在线 2", ts: "t2", ts_epoch: 102 },
          { msg_id: "m1", sender_id: "ou_me", sender_name: "我", content: "在线 1", ts: "t1", ts_epoch: 101 },
        ],
        error: "",
      };
    },
    async doctor() { return { checked_at: 1, checks: [] }; },
  };
  const app = new App({ state, im, poller, turns, profiles, turnLog, logger: { error() {}, warn() {}, info() {} } });
  return { dir, state, profiles, app, calls, poller, turnLog };
}

function sessionRow(sessionId, cwd, extra = {}) {
  return {
    sessionId, cwd, agentAvailable: true, running: false, blank: false,
    parentSessionId: "", origin: "", updatedAt: 1, ...extra,
  };
}

function listSessions(app, rows, fail = false) {
  app.turns.sessionController = {
    list: async () => {
      if (fail) throw new Error("host down");
      return { items: rows };
    },
  };
}

function pinChat(app, body) {
  return app.handle("/api/chat/session/pin", "POST", null, {
    platform: "feishu", chat_id: "oc_pin", ...body,
  });
}

test("GET /api/status exposes panel fields and clamps config", async () => {
  const { app } = makeApp();
  const out = await app.handle("/api/status", "GET");
  assert.equal(out.status, 200);
  assert.equal(out.body.running, true);
  assert.equal(out.body.poll.interval_min, 10);
  assert.equal(out.body.config.poll.min_interval_min, 10);
  assert.equal(out.body.config.dsh.timeout, 600);
  assert.equal(out.body.config.ui, undefined);
});

test("send_mode_default is exposed in status and writable through POST /api/config", async () => {
  const { app } = makeApp();
  let out = await app.handle("/api/status", "GET");
  assert.equal(out.body.config.send_mode_default, "draft");

  out = await app.handle("/api/config", "POST", null, { send_mode_default: "auto" });
  assert.equal(out.status, 200);
  assert.equal(out.body.send_mode_default, "auto");

  out = await app.handle("/api/status", "GET");
  assert.equal(out.body.config.send_mode_default, "auto");

  out = await app.handle("/api/config", "POST", null, { send_mode_default: "nonsense" });
  assert.equal(out.body.send_mode_default, "draft", "非法值回默认，不让配置加载失败");
});

test("command keyword is writable through config and exposed per chat", async () => {
  const { app, state } = makeApp();
  const DEF_REPLY = "24 小时agent值班上线， @ 我即可触发服务";
  let out = await app.handle("/api/config", "GET");
  assert.deepEqual(out.body.command,
    { enabled: true, start_keyword: "启动", reply_enabled: true, reply_text: DEF_REPLY });

  out = await app.handle("/api/config", "POST", null, {
    command: { enabled: true, start_keyword: "  开工  " },
  });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.command,
    { enabled: true, start_keyword: "开工", reply_enabled: true, reply_text: DEF_REPLY });
  assert.deepEqual((await app.handle("/api/config", "GET")).body.command,
    { enabled: true, start_keyword: "开工", reply_enabled: true, reply_text: DEF_REPLY });

  out = await app.handle("/api/config", "POST", null, {
    command: { enabled: true, start_keyword: "   " },
  });
  assert.equal(out.body.ok, false, "启用时关键词不能为空");
  assert.equal(state.data.config.command.start_keyword, "开工", "拒绝时不写坏值");

  out = await app.handle("/api/config", "POST", null, {
    command: { enabled: true, start_keyword: "一".repeat(21) },
  });
  assert.equal(out.body.ok, false, "超长不静默截断");
  assert.equal(state.data.config.command.start_keyword, "开工");

  out = await app.handle("/api/config", "POST", null, {
    command: { enabled: false, start_keyword: "" },
  });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.command,
    { enabled: false, start_keyword: "", reply_enabled: true, reply_text: DEF_REPLY });

  const chat = state.ensureChat("feishu", "oc_cmd_api", { name: "客户", kind: "p2p" });
  chat.command = {
    at: 123, keyword: "开工", msg_id: "m1", result: "started", reason: "已启动值班",
    reply: { at: 124, ok: true, msg_id: "om_reply", error: "" },
  };
  out = await app.handle("/api/chats", "GET");
  assert.deepEqual(out.body.items.find((x) => x.chat_id === "oc_cmd_api").command, {
    at: 123, keyword: "开工", msg_id: "m1", result: "started", reason: "已启动值班",
    reply: { at: 124, ok: true, msg_id: "om_reply", error: "" },
  });
});

test("/api/chats tells the newest message apart from the last read (spec 0079)", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_times", { name: "示例", kind: "p2p" });
  chat.watching = true;
  chat.last_sync = 1700000000;
  chat.recent = [
    { msg_id: "m1", ts_epoch: 1700000050, content: "hi" },
    { msg_id: "m2", ts_epoch: 1700000100, content: "yo" },
  ];
  const out = await app.handle("/api/chats", "GET");
  const row = out.body.items.find((x) => x.chat_id === "oc_times");
  assert.equal(row.poll_at, 1700000000, "上次读取");
  assert.equal(row.last_msg_at, 1700000100, "最近消息");
  assert.equal(row.streamed, false, "假轮询器没有 streamable 时按不走流处理，不抛");
});

test("command reply text is writable, capped and never silently truncated", async () => {
  const { app, state } = makeApp();
  let out = await app.handle("/api/config", "POST", null, {
    command: { reply_text: "  上线 @我  " },
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.command.reply_text, "上线 @我");

  out = await app.handle("/api/config", "POST", null, { command: { reply_enabled: false } });
  assert.equal(out.body.command.reply_enabled, false);
  assert.equal(out.body.command.reply_text, "上线 @我", "关回执不动文案");

  out = await app.handle("/api/config", "POST", null, {
    command: { reply_text: "回".repeat(201) },
  });
  assert.equal(out.body.ok, false, "超长不静默截断");
  assert.equal(state.data.config.command.reply_text, "上线 @我");

  out = await app.handle("/api/config", "POST", null, {
    command: { reply_enabled: true, reply_text: "   " },
  });
  assert.equal(out.status, 200, "空文案允许：等价于不发");
  assert.equal(out.body.command.reply_text, "");
});

test("per-watch send mode is fixed on first watch and survives default changes", async () => {
  const { app, state } = makeApp();
  await app.handle("/api/config", "POST", null, { send_mode_default: "auto" });

  let out = await app.handle("/api/watch", "POST", null, {
    platform: "feishu", chat_id: "oc_send_a", name: "示例对象 A", kind: "p2p", watching: true,
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("feishu", "oc_send_a");
  assert.equal(chat.send_mode, "auto", "首次加入值守固化为当时的默认值");

  out = await app.handle("/api/chat/send-mode", "POST", null, {
    platform: "feishu", chat_id: "oc_send_a", mode: "draft",
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.ok, true);
  assert.equal(out.body.send_mode, "draft");
  assert.equal(out.body.chat.send_mode, "draft");
  assert.equal(chat.send_mode, "draft");

  await app.handle("/api/config", "POST", null, { send_mode_default: "auto" });
  assert.equal(chat.send_mode, "draft", "改全局默认不覆盖已有值班");

  out = await app.handle("/api/chats", "GET");
  assert.equal(out.body.items.find((x) => x.chat_id === "oc_send_a").send_mode, "draft");

  out = await app.handle("/api/chat/send-mode", "POST", null, {
    platform: "feishu", chat_id: "oc_send_a", mode: "nonsense",
  });
  assert.equal(out.body.ok, false);
  assert.equal(chat.send_mode, "draft");
});

test("watch creates target + profile; unwatch cancels without deleting the target", async () => {
  const { app, state, profiles, calls } = makeApp();
  let out = await app.handle("/api/watch", "POST", null, {
    platform: "feishu", chat_id: "oc_abc", name: "示例对象 A", kind: "p2p", watching: true,
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("feishu", "oc_abc");
  assert.equal(chat.watching, true);
  assert.equal(chat.target, true);
  assert.ok(fs.existsSync(profiles.pathFor("feishu", "oc_abc", "示例对象 A")));
  assert.deepEqual(calls.open, ["oc_abc"], "加入值守立刻起一次开场会话");
  assert.equal(out.body.open.ok, true);
  assert.deepEqual(calls.poll.at(-1).opts, { name: "示例对象 A", kind: "p2p", force: true, wake: false });

  out = await app.handle("/api/unwatch", "POST", null, { platform: "feishu", chat_id: "oc_abc" });
  assert.equal(out.body.ok, true);
  assert.equal(chat.watching, false);
  assert.equal(chat.target, true);
  assert.deepEqual(calls.cancel, ["oc_abc"]);
});

test("unwatch marks prior @s as handled so the sweep cannot re-triage them", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_grp", { name: "项目群", kind: "group" });
  chat.watching = true;
  chat.last_epoch = 1000;
  chat.duty.state = "watch";
  chat.duty.event_id = "d-pending";
  chat.duty.event_at = 900;
  chat.duty.sweep_epoch = 0;
  const before = Math.floor(Date.now() / 1000);
  const out = await app.handle("/api/unwatch", "POST", null, { platform: "feishu", chat_id: "oc_grp" });
  assert.equal(out.body.ok, true);
  assert.equal(chat.duty.state, "ignore");
  assert.equal(chat.duty.by, "user");
  assert.ok(chat.duty.sweep_epoch >= before, "水位推到停盯时刻");
  assert.ok(chat.duty.sweep_epoch > 1000);
  assert.equal(chat.duty.event_id, "", "未落地的分诊事件一并清掉");
});

test("inbox groups derive previews from recent only", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", { name: "示例对象 A", kind: "p2p" });
  chat.watching = true;
  state.mergeRecent(chat, [msg("m2", 102), msg("m1", 101, { state: "opened" })]);
  const out = await app.handle("/api/inbox", "GET", new URLSearchParams("filter=todo&limit=40"));
  assert.equal(out.body.grouped, true);
  assert.equal(out.body.items.length, 1);
  assert.equal(out.body.items[0].chat_name, "示例对象 A");
  assert.equal(out.body.items[0].count, 2);
  assert.equal(out.body.items[0].preview[0].msg_id, "m2");
  assert.equal(out.body.counts.todo, 2);
});

test("thread reads online messages and overlays cached states", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", { name: "示例对象 A", kind: "p2p" });
  state.mergeRecent(chat, [msg("m2", 102, { state: "opened" })]);
  const out = await app.handle("/api/thread", "GET", new URLSearchParams("platform=feishu&chat_id=oc_abc&limit=30"));
  assert.equal(out.status, 200);
  assert.equal(out.body.online, true);
  assert.equal(out.body.items.length, 2);
  assert.equal(out.body.items[0].msg_id, "m1");
  assert.equal(out.body.items[1].msg_id, "m2");
  assert.equal(out.body.items[1].state, "opened");
  assert.equal(out.body.items[0].is_self, true);
  assert.equal(out.body.chat.recent, undefined);
});

test("/api/state only affects cached messages and reports not_cached otherwise", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", {});
  state.mergeRecent(chat, [msg("m1", 101)]);
  let out = await app.handle("/api/state", "POST", null, { platform: "feishu", msg_id: "m1", state: "ignored" });
  assert.equal(out.body.ok, true);
  assert.equal(chat.recent[0].state, "ignored");
  out = await app.handle("/api/state", "POST", null, { platform: "feishu", msg_id: "old", state: "ignored" });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "not_cached");
});

test("targets page reads workbooks and saves by chat_id before legacy display name", async () => {
  const { app, state, profiles } = makeApp();
  state.ensureChat("feishu", "oc_a", { name: "同名", kind: "p2p", target: true });
  state.ensureChat("feishu", "oc_b", { name: "同名", kind: "p2p", target: true });
  let out = await app.handle("/api/targets", "GET");
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.items.map((t) => t.name).sort(), ["同名", "同名 (2)"]);
  const target = out.body.items.find((t) => t.name === "同名 (2)");
  assert.equal(target.chat_id, "oc_b");
  assert.match(target.profile, /^# 同名/m);

  // 旧面板只给 platform+name：兼容，写到「同名 (2)」那个会话。
  out = await app.handle("/api/targets/profile", "POST", null, {
    platform: "feishu", name: "同名 (2)", text: "# 同名\n\n- 第二个对象\n",
  });
  assert.equal(out.body.ok, true);
  assert.match(fs.readFileSync(profiles.pathFor("feishu", "oc_b", "同名"), "utf8"), /第二个对象/);

  // 新面板给 chat_id：即使带了会歧义的 name，也只写 chat_id 指向的会话，同名不串。
  out = await app.handle("/api/targets/profile", "POST", null, {
    platform: "feishu", chat_id: "oc_a", name: "同名 (2)", text: "# 同名\n\n- 按 chat_id 写\n",
  });
  assert.equal(out.body.ok, true);
  assert.match(fs.readFileSync(profiles.pathFor("feishu", "oc_a", "同名"), "utf8"), /按 chat_id 写/);
  assert.doesNotMatch(
    fs.readFileSync(profiles.pathFor("feishu", "oc_b", "同名"), "utf8"),
    /按 chat_id 写/,
  );

  // chat_id 不存在、name 也不匹配：not_found，不新造文件。
  out = await app.handle("/api/targets/profile", "POST", null, {
    platform: "feishu", chat_id: "oc_missing", text: "x",
  });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "not_found");
});

test("GET /api/persons lists person files without creating anything", async () => {
  const { app, profiles } = makeApp();
  let out = await app.handle("/api/persons", "GET");
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.items, []);
  assert.equal(fs.existsSync(profiles.peopleRoot), false, "列表只读：不建 people/ 目录");

  profiles.writePerson("feishu", "ou_zhang", "张三", "# 张三\n\n- 采购负责人，先结论后细节\n");
  profiles.writePerson("wecom", "user_li", "李四", "# 李四\n\n- 财务\n");
  out = await app.handle("/api/persons", "GET");
  assert.equal(out.body.ok, true);
  assert.deepEqual(
    out.body.items.map((p) => `${p.platform}:${p.person_id}`).sort(),
    ["feishu:ou_zhang", "wecom:user_li"],
  );
  const zhang = out.body.items.find((p) => p.person_id === "ou_zhang");
  assert.equal(zhang.name, "张三");
  assert.match(zhang.profile, /先结论后细节/);
  assert.match(zhang.profile_excerpt, /采购负责人/);
  assert.equal(zhang.profile_path, profiles.personPathFor("feishu", "ou_zhang"));
  assert.ok(zhang.profile_updated_at > 0);
  assert.equal(zhang.bytes, Buffer.byteLength(zhang.profile, "utf8"));
  assert.deepEqual(zhang.chat_ids, []);

  out = await app.handle("/api/persons", "GET", new URLSearchParams("platform=wecom"));
  assert.deepEqual(out.body.items.map((p) => p.person_id), ["user_li"]);
});

test("GET /api/persons derives chat_ids from recent senders and p2p chat ids", async () => {
  const { app, state, profiles } = makeApp();
  profiles.writePerson("feishu", "ou_zhang", "张三", "# 张三\n\n- 采购\n");
  profiles.writePerson("feishu", "ou_li", "李四", "# 李四\n\n- 财务\n");
  profiles.writePerson("feishu", "ou_wang", "王五", "# 王五\n\n- 客服\n");
  profiles.writePerson("wecom", "ou_zhang", "张三", "# 张三\n\n- 企微同名\n");

  const group = state.ensureChat("feishu", "oc_group", { name: "示例项目群", kind: "group" });
  state.mergeRecent(group, [
    msg("g2", 102, { sender_id: "ou_li", sender_name: "李四" }),
    msg("g1", 101, { sender_id: "ou_zhang", sender_name: "张三" }),
  ]);
  const dm = state.ensureChat("feishu", "oc_dm", { name: "张三", kind: "p2p" });
  state.mergeRecent(dm, [msg("d1", 103, { sender_id: "ou_zhang", sender_name: "张三" })]);
  // 没有消息的私聊：飞书 ou_ 形态的 chat_id 就是对方 open_id，按平台形态兜底。
  state.ensureChat("feishu", "ou_wang", { name: "王五", kind: "p2p" });
  const wecomGroup = state.ensureChat("wecom", "wr_1", { name: "企微群", kind: "group" });
  state.mergeRecent(wecomGroup, [msg("w1", 104, { sender_id: "ou_zhang", sender_name: "张三" })]);

  const out = await app.handle("/api/persons", "GET");
  const forPerson = (platform, id) =>
    out.body.items.find((p) => p.platform === platform && p.person_id === id);

  const zhang = forPerson("feishu", "ou_zhang");
  assert.deepEqual(zhang.chat_ids.map((c) => c.chat_id).sort(), ["oc_dm", "oc_group"]);
  assert.equal(zhang.chat_ids.find((c) => c.chat_id === "oc_group").name, "示例项目群");

  assert.deepEqual(forPerson("feishu", "ou_li").chat_ids.map((c) => c.chat_id), ["oc_group"]);
  assert.deepEqual(
    forPerson("feishu", "ou_wang").chat_ids.map((c) => c.chat_id),
    ["ou_wang"],
    "无消息私聊按 chat_id 兜底",
  );
  // 平台不串：企微同名人物只看企微会话。
  assert.deepEqual(
    forPerson("wecom", "ou_zhang").chat_ids.map((c) => `${c.platform}:${c.chat_id}`),
    ["wecom:wr_1"],
  );
});

test("POST /api/persons/profile honours base_mtime and the 12KB hard limit", async () => {
  const { app, profiles } = makeApp();
  let out = await app.handle("/api/persons/profile", "POST", null, {
    platform: "feishu", person_id: "ou_zhang", name: "张三",
    text: "# 张三\n\n- 先结论后细节\n",
  });
  assert.equal(out.body.ok, true);
  const file = profiles.personPathFor("feishu", "ou_zhang");
  assert.equal(out.body.profile_path, file);
  assert.match(out.body.profile, /先结论后细节/);
  assert.equal(out.body.profile, fs.readFileSync(file, "utf8"));
  const base = out.body.profile_updated_at;
  assert.ok(base > 0);

  // 面板拿到的 base_mtime 与磁盘一致：正常覆盖。
  out = await app.handle("/api/persons/profile", "POST", null, {
    platform: "feishu", person_id: "ou_zhang", text: "# 张三\n\n- 只看结论\n", base_mtime: base,
  });
  assert.equal(out.body.ok, true);

  // 磁盘比 base_mtime 新（agent 刚写过）：回 stale，且不覆盖。
  out = await app.handle("/api/persons/profile", "POST", null, {
    platform: "feishu", person_id: "ou_zhang", text: "# 张三\n\n- 面板旧草稿\n", base_mtime: base - 5,
  });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "stale");
  assert.match(fs.readFileSync(file, "utf8"), /只看结论/);
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /面板旧草稿/);

  // 12KB 硬上限：按 UTF-8 字节拒写，不截断。
  out = await app.handle("/api/persons/profile", "POST", null, {
    platform: "feishu", person_id: "ou_zhang", text: "字".repeat(4097),
  });
  assert.equal(out.body.ok, false);
  assert.match(out.body.reason, /12KB/);
  assert.equal(fs.readFileSync(file, "utf8"), "# 张三\n\n- 只看结论\n");

  // 缺 platform / person_id：bad_request。
  out = await app.handle("/api/persons/profile", "POST", null, { text: "x" });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "bad_request");
});

test("two people with the same display name never cross-write", async () => {
  const { app, profiles } = makeApp();
  const a = profiles.writePerson("feishu", "ou_a1", "张三", "# 张三\n\n- A 的结论\n");
  const b = profiles.writePerson("feishu", "ou_b1", "张三", "# 张三\n\n- B 的结论\n");
  assert.notEqual(a.path, b.path);

  const out = await app.handle("/api/persons/profile", "POST", null, {
    platform: "feishu", person_id: "ou_a1", name: "张三", text: "# 张三\n\n- A 更新\n",
  });
  assert.equal(out.body.ok, true);
  assert.match(fs.readFileSync(a.path, "utf8"), /A 更新/);
  assert.match(fs.readFileSync(b.path, "utf8"), /B 的结论/);
  assert.doesNotMatch(fs.readFileSync(b.path, "utf8"), /A 更新/);

  const list = (await app.handle("/api/persons", "GET")).body.items
    .filter((p) => p.name === "张三").map((p) => p.person_id).sort();
  assert.deepEqual(list, ["ou_a1", "ou_b1"], "同名不同 ID 各自一份");
});

test("DELETE /api/persons deletes one file and reports whether it existed", async () => {
  const { app, profiles } = makeApp();
  const a = profiles.writePerson("feishu", "ou_a1", "张三", "# 张三\n");
  const b = profiles.writePerson("feishu", "ou_b1", "李四", "# 李四\n");

  let out = await app.handle("/api/persons", "DELETE", null,
    { platform: "feishu", person_id: "ou_a1" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.deleted, true);
  assert.equal(fs.existsSync(a.path), false);
  assert.equal(fs.existsSync(b.path), true, "只删指定那份");

  out = await app.handle("/api/persons", "DELETE", null,
    { platform: "feishu", person_id: "ou_a1" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.deleted, false, "文件本来不存在也回 ok");

  out = await app.handle("/api/persons", "DELETE", null, { platform: "feishu" });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "bad_request");
  assert.equal((await app.handle("/api/persons/profile", "DELETE")).status, 404);
});

test("/api/targets gives p2p rows the person file as their one memory file", async () => {
  const { app, state, profiles } = makeApp();
  state.ensureChat("feishu", "ou_zhang", { name: "张三", kind: "p2p", target: true });
  state.ensureChat("feishu", "oc_group", { name: "示例项目群", kind: "group", target: true });
  state.ensureChat("wecom", "zhangsan", { name: "企微张三", kind: "p2p", target: true });
  const known = profiles.writePerson("feishu", "ou_zhang", "张三", "# 张三\n\n- 采购负责人\n");

  const out = await app.handle("/api/targets", "GET");
  assert.equal(out.status, 200);
  const row = (platform, chatId) =>
    out.body.items.find((t) => t.platform === platform && t.chat_id === chatId);

  const zhang = row("feishu", "ou_zhang");
  assert.match(zhang.profile, /^# 张三/m, "单聊 profile* 就是人物档案");
  assert.equal(zhang.profile_path, known.path);
  assert.equal(zhang.person.person_id, "ou_zhang");
  assert.equal(zhang.person.path, known.path);
  assert.match(zhang.person.excerpt, /采购负责人/);
  assert.ok(zhang.person.updated_at > 0);
  assert.equal(zhang.person.exists, true);
  assert.equal(fs.existsSync(profiles.pathFor("feishu", "ou_zhang", "张三")), false,
    "单聊不再生成会话工作本");

  const wecom = row("wecom", "zhangsan");
  assert.equal(wecom.person.person_id, "zhangsan");
  assert.equal(wecom.profile_path, profiles.personPathFor("wecom", "zhangsan"));
  assert.equal(wecom.person.exists, true, "targets 会 ensure 这个会话的记忆文件");
  assert.equal(fs.existsSync(wecom.profile_path), true);
  assert.equal(fs.existsSync(profiles.pathFor("wecom", "zhangsan", "企微张三")), false);

  const group = row("feishu", "oc_group");
  assert.equal(group.person, undefined, "群不挂 person");
  assert.equal(group.profile_path, profiles.pathFor("feishu", "oc_group", "示例项目群"));
  assert.match(group.profile, /## 群内工作要求/, "群仍是会话工作本");
});

test("watch on a DM with a known sender creates the person file only", async () => {
  const { app, state, profiles } = makeApp();
  const chat = state.ensureChat("feishu", "oc_dm", { name: "张三", kind: "p2p" });
  state.mergeRecent(chat, [msg("m1", 101, { sender_id: "ou_zhang", sender_name: "张三" })]);
  const out = await app.handle("/api/watch", "POST", null, {
    platform: "feishu", chat_id: "oc_dm", name: "张三", kind: "p2p", watching: true,
  });
  assert.equal(out.body.ok, true);
  assert.equal(fs.existsSync(profiles.personPathFor("feishu", "ou_zhang")), true);
  assert.equal(fs.existsSync(profiles.pathFor("feishu", "oc_dm", "张三")), false,
    "单聊加入值守不再生成第二份 md");
});

test("/api/targets adopts a legacy DM workbook on first sight", async () => {
  const { app, state, profiles } = makeApp();
  state.ensureChat("feishu", "ou_zhang", { name: "张三", kind: "p2p", target: true });
  const legacy = profiles.ensure("feishu", "ou_zhang", "张三");
  profiles.write("feishu", "ou_zhang", "张三",
    "# 张三\n\n## 历史结论\n\n- 旧结论：只在企微找他\n");
  const before = fs.readFileSync(legacy.path);

  const out = await app.handle("/api/targets", "GET");
  const row = out.body.items.find((t) => t.chat_id === "ou_zhang");
  const person = profiles.personPathFor("feishu", "ou_zhang");
  assert.equal(row.profile_path, person);
  assert.deepEqual(fs.readFileSync(person), before, "整文件搬运，内容逐字节不变");
  assert.equal(fs.existsSync(legacy.path), false, "旧路径消失，私聊只剩一份");
  assert.match(row.profile, /只在企微找他/);
  assert.equal(row.person.exists, true);

  // 再拉一次不会重复搬、也不会把人物档案写回工作本。
  const again = await app.handle("/api/targets", "GET");
  assert.equal(again.body.items.find((t) => t.chat_id === "ou_zhang").profile_path, person);
  assert.equal(fs.existsSync(legacy.path), false);
});

test("POST /api/targets/profile writes the DM person file, never a workbook", async () => {
  const { app, state, profiles } = makeApp();
  const chat = state.ensureChat("feishu", "ou_zhang", { name: "张三", kind: "p2p", target: true });
  state.mergeRecent(chat, [msg("m1", 101, { sender_id: "ou_zhang", sender_name: "张三" })]);

  const out = await app.handle("/api/targets/profile", "POST", null, {
    platform: "feishu", chat_id: "ou_zhang", name: "张三", text: "# 张三\n\n- 先结论后细节\n",
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.profile_path, profiles.personPathFor("feishu", "ou_zhang"));
  assert.match(fs.readFileSync(out.body.profile_path, "utf8"), /先结论后细节/);
  assert.equal(fs.existsSync(profiles.pathFor("feishu", "ou_zhang", "张三")), false);
});

test("forget removes the workbook and chat but keeps person files", async () => {
  const { app, state, profiles } = makeApp();
  const chat = state.ensureChat("feishu", "ou_zhang", { name: "张三", kind: "p2p", target: true });
  chat.watching = true;
  const book = profiles.ensure("feishu", "ou_zhang", "张三");
  const person = profiles.writePerson("feishu", "ou_zhang", "张三", "# 张三\n\n- 跨会话保留\n");

  const out = await app.handle("/api/forget", "DELETE", null, {
    platform: "feishu", chat_id: "ou_zhang",
  });
  assert.equal(out.body.ok, true);
  assert.equal(state.getChat("feishu", "ou_zhang"), null);
  assert.equal(fs.existsSync(book.path), false, "会话工作本随会话删除");
  assert.equal(fs.existsSync(person.path), true, "人物档案不随会话删除");
  assert.match(fs.readFileSync(person.path, "utf8"), /跨会话保留/);
});

test("chatWake refuses blocked/unwatched and starts a real turn for pending", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", { name: "示例对象 A", kind: "p2p" });
  state.mergeRecent(chat, [msg("m1", 101)]);

  let out = await app.handle("/api/chat/wake", "POST", null, { platform: "feishu", chat_id: "oc_abc" });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "not_watching");

  chat.watching = true;
  out = await app.handle("/api/chat/wake", "POST", null, { platform: "feishu", chat_id: "oc_abc" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.pending, 1);
  assert.deepEqual(calls.wake, ["oc_abc"]);
});

test("chatWake refuses when there is nothing pending", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", { name: "示例对象 A", kind: "p2p" });
  chat.watching = true;
  state.mergeRecent(chat, [msg("m1", 101, { state: "replied" })]);
  const out = await app.handle("/api/chat/wake", "POST", null, {
    platform: "feishu", chat_id: "oc_abc",
  });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "no_pending");
  assert.equal(out.body.pending, 0);
  assert.deepEqual(calls.wake, []);
});

test("block marks pending as ignored, clears bodies and cancels the turn", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", { name: "示例对象 A", kind: "p2p" });
  chat.watching = true;
  state.mergeRecent(chat, [msg("m1", 101)]);
  const out = await app.handle("/api/chat/block", "POST", null, {
    platform: "feishu", chat_id: "oc_abc", blocked: true,
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.ignored, 1);
  assert.equal(chat.recent[0].state, "ignored");
  assert.equal(chat.recent[0].content, "");
  assert.ok(chat.blocked_at > 0);
  assert.deepEqual(calls.cancel, ["oc_abc"]);
});

test("manual send uses the platform adapter and closes the pending pointer", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_abc", {});
  state.mergeRecent(chat, [msg("m1", 101)]);
  const out = await app.handle("/api/send", "POST", null, {
    platform: "feishu", chat_id: "oc_abc", text: "我来回", msg_id: "m1",
  });
  assert.equal(out.body.ok, true);
  assert.deepEqual(calls.send, [{ chatId: "oc_abc", text: "我来回" }]);
  assert.equal(chat.recent[0].state, "replied");
  assert.equal(chat.recent[0].content, "");
});

test("manual send never starts watch; opening duty is an explicit agent action", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_send_p2p", { name: "示例对象 A", kind: "p2p" });
  const out = await app.handle("/api/send", "POST", null, {
    platform: "feishu", chat_id: "oc_send_p2p", text: "我先说一句",
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.watch, undefined, "发送响应不再夹带值守副作用");
  assert.equal(chat.watching, false);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls.open, []);
  assert.equal(calls.poll.length, 0, "不自动补拉、不自动开场");
});

test("watch reports already when the chat is already on duty with a session", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_already", { name: "示例对象 E", kind: "p2p" });
  chat.watching = true;
  chat.timer = 1;
  chat.dsh_session = "session_demo";
  const q = new URLSearchParams("platform=feishu&chat_id=oc_already&watching=1");
  const out = await app.handle("/api/watch", "GET", q);
  assert.equal(out.body.ok, true);
  assert.equal(out.body.already, true);
  assert.deepEqual(calls.open, [], "已在值守就不重复开场");
});

test("GET routes accept query-string params like the contract says", async () => {
  const { app, state } = makeApp();
  const q = new URLSearchParams("platform=feishu&chat_id=oc_q&name=Query&kind=p2p&watching=1");
  const out = await app.handle("/api/watch", "GET", q);
  assert.equal(out.body.ok, true);
  assert.equal(state.getChat("feishu", "oc_q").watching, true);
  const s = await app.handle("/api/chat/session", "GET", new URLSearchParams("platform=feishu&chat_id=oc_q"));
  assert.equal(s.body.ok, true);
  assert.equal(s.body.session_id, "");
});

test("unknown routes and wrong methods 404 without leaking", async () => {
  const { app } = makeApp();
  assert.equal((await app.handle("/api/nope", "GET")).status, 404);
  assert.equal((await app.handle("/api/watch", "GET")).status, 200); // GET route exists but needs params
  assert.equal((await app.handle("/api/forget", "GET")).status, 404);
});

test("config POST clamps and persists", async () => {
  const { app, state } = makeApp();
  const out = await app.handle("/api/config", "POST", null, { poll: { interval_min: 1, per_chat_limit: 5 } });
  assert.equal(out.body.poll.interval_min, 10);
  assert.equal(state.data.config.poll.per_chat_limit, 5);
  assert.equal((await app.handle("/api/config", "GET")).body.poll.interval_min, 10);

  const life = await app.handle("/api/config", "POST", null,
    { dsh: { idle_reset_min: 0, warm_min: 99999 } });
  assert.equal(life.body.dsh.warm_min, 1440);
  assert.equal("idle_reset_min" in life.body.dsh, false, "退役键不再回给面板");
  const readback = (await app.handle("/api/config", "GET")).body;
  assert.equal(readback.dsh.warm_min, 1440);
  assert.equal("idle_reset_min" in readback.dsh, false);
  // 只改 dsh 不能把 poll 的已存值带回默认。
  assert.equal(readback.poll.per_chat_limit, 5);
  // 命中回执默认开，显式关闭后读回 false，且不影响同段其它 dsh 键。
  const ack = await app.handle("/api/config", "POST", null, { dsh: { ack_reaction: false } });
  assert.equal(ack.body.dsh.ack_reaction, false);
  const ackRead = (await app.handle("/api/config", "GET")).body;
  assert.equal(ackRead.dsh.ack_reaction, false);
  assert.equal(ackRead.dsh.warm_min, 1440);
  assert.equal(ackRead.poll.per_chat_limit, 5);
});

test("opening a thread only polls; it never starts a turn", async () => {
  const { app, calls } = makeApp();
  const out = await app.handle("/api/thread", "GET",
    new URLSearchParams("platform=feishu&chat_id=oc_abc&fetch=1&limit=30"));
  assert.equal(out.body.online, true);
  assert.equal(calls.poll.length, 1);
  assert.equal(calls.poll[0].opts.wake, false);
  assert.equal(calls.wake.length, 0);
  assert.equal(calls.fetchThread.length, 0);
});

test("manual poll no longer bypasses the cooldown with force", async () => {
  const { app, calls } = makeApp();
  await app.handle("/api/poll", "POST", null, { platform: "feishu", chat_id: "oc_abc" });
  assert.equal(calls.poll.length, 1);
  assert.notEqual(calls.poll[0].opts.force, true);
});

test("wecom group can be added by display name + chat_id", async () => {
  const { app, state } = makeApp();
  const out = await app.handle("/api/watch", "POST", null, {
    platform: "wecom", chat_id: "wr_group_1", name: "客户群", kind: "group", watching: true,
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("wecom", "wr_group_1");
  assert.equal(chat.kind, "group");
  assert.equal(chat.watching, true);
  assert.equal(chat.name, "客户群");
  assert.ok(out.body.chat);
  assert.equal(out.body.chat.recent, undefined);
});

test("dingtalk joins watch and auto-enables; unknown platforms are rejected", async () => {
  const { app, state } = makeApp();
  const legacy = state.ensureChat("dingtalk", "cid_legacy", { name: "钉钉旧会话", kind: "p2p" });
  legacy.watching = true;
  const out = await app.handle("/api/watch", "POST", null, {
    platform: "dingtalk", chat_id: "cid_new", name: "新会话", kind: "p2p",
  });
  assert.equal(out.body.ok, true);
  assert.ok(state.getChat("dingtalk", "cid_new"));
  assert.ok(state.data.config.platforms.includes("dingtalk"));

  const off = await app.handle("/api/platforms", "POST", null,
    { platform: "dingtalk", enabled: false });
  assert.equal(off.body.ok, true);
  assert.equal(state.data.config.platforms.includes("dingtalk"), false);

  const on = await app.handle("/api/platforms", "POST", null,
    { platform: "dingtalk", enabled: true });
  assert.equal(on.body.ok, true);
  assert.ok(state.data.config.platforms.includes("dingtalk"));

  const bad = await app.handle("/api/watch", "POST", null, { platform: "slack", chat_id: "x" });
  assert.equal(bad.body.ok, false);
  assert.match(bad.body.reason, /不支持/);
});

test("chat mode writes watching/timer/wake_mode for groups and now for DMs", async () => {
  const { app, state, calls } = makeApp();
  let out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", name: "示例群", kind: "group", mode: "all",
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("feishu", "oc_grp");
  assert.equal(chat.watching, true);
  assert.equal(chat.timer, 1);
  assert.equal(chat.wake_mode, "all");
  assert.equal(out.body.chat.wake_mode, "all");

  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", mode: "mention",
  });
  assert.equal(chat.wake_mode, "mention");
  assert.equal(chat.timer, 1);

  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", mode: "off",
  });
  assert.equal(chat.watching, false);
  assert.equal(chat.timer, -1);
  assert.deepEqual(calls.cancel, ["oc_grp"]);

  // 私聊：all = 每条都唤醒（默认口径），mention = 只认 @。
  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_dm", name: "示例对象", kind: "p2p", mode: "all",
  });
  assert.equal(out.body.ok, true);
  const dm = state.getChat("feishu", "oc_dm");
  assert.equal(dm.wake_mode, "all");
  assert.equal(dm.watching, true);
  assert.equal(dm.timer, 1);
  assert.equal(out.body.chat.mentionable, true);

  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_dm", mode: "mention",
  });
  assert.equal(out.body.ok, true);
  assert.equal(dm.wake_mode, "mention");

  // 企微读不到 @ 信息：私聊 mention 明确拒绝，all 照常。
  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "wecom", chat_id: "zhangsan", name: "示例对象", kind: "p2p", mode: "mention",
  });
  assert.equal(out.body.ok, false);
  assert.match(out.body.reason, /读不到 @/);
  assert.equal(state.getChat("wecom", "zhangsan").watching, false, "拒绝时不能留下半开状态");
  out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "wecom", chat_id: "zhangsan", kind: "p2p", mode: "all",
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.chat.mentionable, false);
});

test("wecom groups cannot choose mention; joining watch falls back to all", async () => {
  const { app, state } = makeApp();
  let out = await app.handle("/api/chat/mode", "POST", null, {
    platform: "wecom", chat_id: "wx_group", name: "企微群", kind: "group", mode: "mention",
  });
  assert.equal(out.body.ok, false);
  assert.match(out.body.reason, /读不到 @/);
  assert.equal(state.getChat("wecom", "wx_group").watching, false, "拒绝时不能留下半开状态");

  out = await app.handle("/api/watch", "POST", null, {
    platform: "wecom", chat_id: "wx_group", name: "企微群", kind: "group", watching: true,
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("wecom", "wx_group");
  assert.equal(chat.wake_mode, "all");
  assert.equal(out.body.chat.wake_mode, "all");
  assert.match(out.body.notice || "", /全部消息/);
});

test("chat list exposes whether mention mode can work per platform", async () => {
  const { app, state } = makeApp();
  state.ensureChat("feishu", "oc_dm", { name: "飞书对象", kind: "p2p" }).watching = true;
  state.ensureChat("wecom", "wx_dm", { name: "企微对象", kind: "p2p" }).watching = true;
  const out = await app.handle("/api/chats", "GET");
  assert.equal(out.status, 200);
  const byPlatform = Object.fromEntries(out.body.items.map((c) => [c.platform, c]));
  assert.equal(byPlatform.feishu.mentionable, true);
  assert.equal(byPlatform.wecom.mentionable, false);
});

test("session reset opens a new session immediately for watched chats", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_rs", { name: "值守对象", kind: "p2p" });
  chat.watching = true;
  chat.dsh_session = "session-old";
  chat.session_turns = 4;

  let out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_rs" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.previous, "session-old");
  assert.equal(chat.dsh_session, "", "先解绑");
  assert.equal(chat.session_turns, 0);
  assert.deepEqual(calls.open, ["oc_rs"], "值守中要立刻在新会话里开场");
  assert.equal(out.body.open.ok, true);

  // 未值守：只解绑，不起来会话。
  const idle = state.ensureChat("feishu", "oc_rs_idle", { name: "未值守对象", kind: "p2p" });
  idle.dsh_session = "session-idle";
  out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_rs_idle" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open, null);
  assert.deepEqual(calls.open, ["oc_rs"], "未值守不该起 turn");

  // 屏蔽：同样只解绑。
  const blocked = state.ensureChat("feishu", "oc_rs_blocked", { name: "屏蔽对象", kind: "p2p" });
  blocked.watching = true;
  blocked.blocked = true;
  blocked.dsh_session = "session-blocked";
  out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_rs_blocked" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open, null);
  assert.deepEqual(calls.open, ["oc_rs"]);

  // 在飞：先打断，再在新会话开场；两个动作都要发生。
  const running = state.ensureChat("feishu", "oc_rs_running", { name: "在飞对象", kind: "p2p" });
  running.watching = true;
  running.dsh_session = "session-running";
  app.turns.cancel = () => true;
  out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_rs_running" });
  assert.equal(out.body.interrupted, true);
  assert.equal(out.body.open.ok, true);
  assert.deepEqual(calls.open, ["oc_rs", "oc_rs_running"]);
});

test("re-joining a DM that was switched off restores polling and keeps its mode", async () => {
  const { app, state, calls } = makeApp();
  // 先在「全部消息」里盯上，再切到不盯；timer 会变成 -1。
  await app.handle("/api/chat/mode", "POST", null,
    { platform: "feishu", chat_id: "oc_readd", name: "对象", kind: "p2p", mode: "all" });
  const chat = state.getChat("feishu", "oc_readd");
  chat.wake_mode = "all";
  await app.handle("/api/chat/mode", "POST", null,
    { platform: "feishu", chat_id: "oc_readd", mode: "off" });
  assert.equal(chat.watching, false);
  assert.equal(chat.timer, -1);
  assert.equal(chat.wake_mode, "all", "off 不改写关注程度");

  // 重新从搜索里加入值守：timer 要回到 1，否则 candidates 跳过它、看着在盯其实不拉。
  const out = await app.handle("/api/watch", "POST", null,
    { platform: "feishu", chat_id: "oc_readd", name: "对象", kind: "p2p", watching: true });
  assert.equal(out.body.ok, true);
  assert.equal(chat.watching, true);
  assert.equal(chat.timer, 1);
  assert.equal(chat.wake_mode, "all", "沿用上次的关注程度，不能静默变成只认 @");
  assert.deepEqual(calls.open, ["oc_readd", "oc_readd"], "重新加入也要立刻开会话");
});

test("re-adding an already watching chat with a session does not open another turn", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_dup", { name: "对象", kind: "p2p" });
  chat.watching = true;
  chat.timer = 1;
  chat.dsh_session = "session-dup";
  const out = await app.handle("/api/watch", "POST", null,
    { platform: "feishu", chat_id: "oc_dup", name: "对象", kind: "p2p", watching: true });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open, null, "已经盯上且有会话：不重复开场");
  assert.deepEqual(calls.open, []);

  // 会话丢了（重开/漂移）时补开。
  chat.dsh_session = "";
  const out2 = await app.handle("/api/watch", "POST", null,
    { platform: "feishu", chat_id: "oc_dup", watching: true });
  assert.equal(out2.body.open.ok, true);
  assert.deepEqual(calls.open, ["oc_dup"]);
});

test("changing workspace for a watched chat opens a session when the old one was dropped", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_ws", { name: "对象", kind: "p2p" });
  chat.watching = true;
  chat.timer = 1;
  chat.dsh_session = "";
  const out = await app.handle("/api/chat/workspace", "POST", null,
    { platform: "feishu", chat_id: "oc_ws", workspace: "/tmp" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open.ok, true);
  assert.deepEqual(calls.open, ["oc_ws"]);
});

test("reset reports running instead of silently doing nothing when a live turn holds the chat", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_busy", { name: "在飞", kind: "p2p" });
  chat.watching = true;
  chat.dsh_session = "session-old";
  app.turns.busy = () => true;
  app.turns.cancel = () => false; // 模拟 cancel 拿不到句柄
  const out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_busy" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open.ok, true);
  assert.equal(out.body.open.skipped, "running");
  assert.equal(chat.dsh_session, "", "解绑照常生效");
});

test("pinning the current auto-bound session only marks pinned and exposes it in reads", async () => {
  const { app, state, calls, dir } = makeApp();
  const chat = state.ensureChat("feishu", "oc_pin", { name: "固定对象", kind: "p2p" });
  const cwd = workspaces.normalize(dir);
  chat.watching = true;
  chat.target = true;
  chat.dsh_session = "session-auto";
  chat.workspace = cwd;
  chat.session_turns = 3;
  chat.prompt_session = "session-auto";
  chat.session_bound_at = 123;
  chat.last_warm_at = 456;
  chat.last_warm_ok = true;
  chat.last_reset = { at: 123, reason: "idle" };
  chat.wake = { at: 10, failed: true, turn_id: "old-turn", active: false };
  listSessions(app, [sessionRow("session-auto", cwd)]);

  let out = await pinChat(app, { session_id: "  session-auto  " });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.pinned, true);
  assert.equal(out.body.session_id, "session-auto");
  assert.equal(out.body.previous, "session-auto");
  assert.equal(out.body.interrupted, false);
  assert.equal(out.body.chat.session_pinned, true);
  assert.equal(chat.session_pinned, true);
  assert.equal(chat.dsh_session, "session-auto");
  assert.equal(chat.session_turns, 3, "同一会话不清轮数");
  assert.equal(chat.prompt_session, "session-auto", "同一会话不丢首轮标记");
  assert.equal(chat.session_bound_at, 123, "不改绑定时刻");
  assert.equal(chat.last_warm_at, 456);
  assert.equal(chat.last_warm_ok, true);
  assert.deepEqual(chat.last_reset, { at: 123, reason: "idle" });
  assert.deepEqual(chat.wake, { at: 10, failed: true, turn_id: "old-turn", active: false });
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.wake, []);
  assert.deepEqual(calls.open, []);

  out = await pinChat(app, { session_id: "session-auto" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.pinned, true);
  assert.equal(out.body.interrupted, false);
  assert.deepEqual(calls.cancel, [], "重复固定同一会话幂等且不打断");

  const chats = await app.handle("/api/chats", "GET");
  const row = chats.body.items.find((c) => c.platform === "feishu" && c.chat_id === "oc_pin");
  assert.equal(row.session_pinned, true);
  const sess = await app.handle("/api/chat/session", "GET",
    new URLSearchParams({ platform: "feishu", chat_id: "oc_pin" }));
  assert.equal(sess.body.pinned, true);
  assert.equal(sess.body.session_id, "session-auto");
});

test("rebinding to another session cancels the old turn and resets first-turn state", async () => {
  const { app, state, calls, dir } = makeApp();
  const cwd = workspaces.normalize(dir);
  const chat = state.ensureChat("feishu", "oc_pin", { name: "改绑对象", kind: "p2p" });
  chat.watching = true;
  chat.target = true;
  chat.dsh_session = "session-old";
  chat.workspace = cwd;
  chat.session_turns = 5;
  chat.prompt_session = "session-old";
  chat.session_bound_at = 100;
  chat.last_warm_at = 200;
  chat.last_warm_ok = false;
  chat.last_reset = { at: 50, reason: "workspace" };
  chat.wake = { at: 99, failed: true, turn_id: "old-turn", active: true };
  chat.duty.state = "closing";
  chat.duty.decided_at = 200;
  chat.duty.close_at = 300;
  chat.last_error = "session_pinned_missing";
  chat.last_turn = { ok: false, reason: "session_pinned_missing", at: 99 };
  listSessions(app, [sessionRow("session-new", cwd)]);
  app.turns.cancel = (platform, chatId, reason) => {
    calls.cancel.push(chatId);
    calls.cancelReasons.push(reason || "");
    return true;
  };

  const before = Date.now() / 1000;
  const out = await pinChat(app, { session_id: "session-new" });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.pinned, true);
  assert.equal(out.body.session_id, "session-new");
  assert.equal(out.body.previous, "session-old");
  assert.equal(out.body.interrupted, true);
  assert.deepEqual(calls.cancel, ["oc_pin"]);
  assert.deepEqual(calls.cancelReasons, ["session_pin"]);
  assert.deepEqual(calls.wake, []);
  assert.deepEqual(calls.open, []);
  assert.equal(chat.dsh_session, "session-new");
  assert.equal(chat.session_pinned, true);
  assert.ok(chat.session_bound_at >= before);
  assert.equal(chat.session_turns, 0);
  assert.equal(chat.prompt_session, "");
  assert.equal(chat.last_warm_at, 0);
  assert.equal(chat.last_warm_ok, null);
  assert.equal(chat.wake.active, false);
  assert.equal(chat.wake.failed, false);
  assert.equal(chat.wake.turn_id, "");
  assert.deepEqual(chat.last_reset, { at: 0, reason: "" });
  assert.equal(chat.workspace, cwd);
  assert.equal(chat.duty.state, "watch");
  assert.equal(chat.duty.close_at, 0);
  assert.equal(chat.last_error, "");
  assert.deepEqual(chat.last_turn, { ok: null, reason: "", at: 0 });
});

test("unpinning keeps the current session and all of its counters", async () => {
  const { app, state, calls, dir } = makeApp();
  const cwd = workspaces.normalize(dir);
  const chat = state.ensureChat("feishu", "oc_pin", { name: "解除对象", kind: "p2p" });
  chat.watching = true;
  chat.target = true;
  chat.dsh_session = "session-keep";
  chat.workspace = cwd;
  chat.session_pinned = true;
  chat.session_turns = 4;
  chat.prompt_session = "session-keep";
  chat.session_bound_at = 111;
  chat.last_warm_at = 222;
  chat.last_warm_ok = true;
  chat.last_reset = { at: 5, reason: "idle" };
  chat.wake = { at: 6, failed: true, turn_id: "turn", active: true };
  const before = JSON.stringify(chat);

  let out = await pinChat(app, { session_id: "   " });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.pinned, false);
  assert.equal(out.body.session_id, "session-keep");
  assert.equal(out.body.previous, "session-keep");
  assert.equal(out.body.interrupted, false);
  assert.equal(out.body.chat.session_pinned, false);
  assert.equal(chat.session_pinned, false);
  const after = JSON.parse(JSON.stringify(chat));
  const expected = JSON.parse(before);
  expected.session_pinned = false;
  assert.deepEqual(after, expected, "解除固定只改 session_pinned");
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.wake, []);
  assert.deepEqual(calls.open, []);

  out = await pinChat(app, { session_id: "" });
  assert.equal(out.body.ok, true, "对未固定会话解除仍幂等成功");
  assert.equal(out.body.pinned, false);
  assert.deepEqual(JSON.parse(JSON.stringify(chat)), expected);
});

test("pin rejects invalid requests and targets without changing state", async () => {
  const cases = [
    { name: "missing platform", mutate: (b) => { delete b.platform; }, reason: "bad_request" },
    { name: "non-string platform", mutate: (b) => { b.platform = 7; }, reason: "bad_request" },
    { name: "missing chat_id", mutate: (b) => { delete b.chat_id; }, reason: "bad_request" },
    { name: "empty chat_id", mutate: (b) => { b.chat_id = ""; }, reason: "bad_request" },
    { name: "missing session_id", mutate: (b) => { delete b.session_id; }, reason: "bad_request" },
    { name: "non-string session_id", mutate: (b) => { b.session_id = 42; }, reason: "bad_request" },
    { name: "space in id", mutate: (b) => { b.session_id = "session bad"; }, reason: "bad_session_id" },
    { name: "newline in id", mutate: (b) => { b.session_id = "session\nbad"; }, reason: "bad_session_id" },
    { name: "control char in id", mutate: (b) => { b.session_id = "session\u0007bad"; }, reason: "bad_session_id" },
    { name: "id too long", mutate: (b) => { b.session_id = "s".repeat(201); }, reason: "bad_session_id" },
    { name: "chat not found", mutate: (b) => { b.chat_id = "oc_missing"; }, reason: "not_found" },
    { name: "host not ready", hostReady: false, rows: () => [], reason: "host_unavailable" },
    { name: "no session controller", noController: true, rows: () => [], reason: "host_unavailable" },
    { name: "list rejected", rows: () => [], listFail: true, reason: "host_unavailable" },
    {
      name: "session not found",
      rows: (dir) => [sessionRow("session-other", dir)],
      reason: "session_not_found",
    },
    {
      name: "subagent session",
      rows: (dir) => [sessionRow("session-new", dir, { origin: "subagent" })],
      reason: "session_not_assignable",
    },
    {
      name: "parented session",
      rows: (dir) => [sessionRow("session-new", dir, { parentSessionId: "session-parent" })],
      reason: "session_not_assignable",
    },
    {
      name: "agent unavailable",
      rows: (dir) => [sessionRow("session-new", dir, { agentAvailable: false })],
      reason: "session_unavailable",
    },
    {
      name: "session used by another auto-bound chat",
      other: "session-new",
      rows: (dir) => [sessionRow("session-new", dir)],
      reason: "session_in_use",
    },
    {
      name: "session used by another pinned chat",
      other: "session-new",
      otherPinned: true,
      rows: (dir) => [sessionRow("session-new", dir)],
      reason: "session_in_use",
    },
    {
      name: "session has no cwd",
      rows: () => [sessionRow("session-new", "")],
      reason: "workspace_missing",
    },
    {
      name: "session cwd is gone",
      rows: (dir) => [sessionRow("session-new", path.join(dir, "gone"))],
      reason: "workspace_missing",
    },
  ];
  for (const tc of cases) {
    const { app, state, calls, dir } = makeApp();
    const cwd = workspaces.normalize(dir);
    const chat = state.ensureChat("feishu", "oc_pin", { name: "固定对象", kind: "p2p" });
    Object.assign(chat, {
      watching: true, target: true, dsh_session: "session-old", workspace: cwd,
      session_turns: 2, prompt_session: "session-old", session_pinned: false,
    });
    const other = state.ensureChat("feishu", "oc_other", { name: "别处", kind: "p2p" });
    if (tc.other) other.dsh_session = tc.other;
    if (tc.otherPinned) other.session_pinned = true;
    if (tc.rows) listSessions(app, tc.rows(dir), !!tc.listFail);
    if (tc.hostReady === false) app.turns.hostReady = () => false;
    if (tc.noController) app.turns.sessionController = null;
    const body = { platform: "feishu", chat_id: "oc_pin", session_id: "session-new" };
    if (tc.mutate) tc.mutate(body);
    const before = JSON.stringify(state.data);
    const out = await app.handle("/api/chat/session/pin", "POST", null, body);
    assert.equal(out.status, 200, tc.name);
    assert.equal(out.body.ok, false, tc.name);
    assert.equal(out.body.reason, tc.reason, tc.name);
    assert.equal(JSON.stringify(state.data), before, tc.name + " 不得改状态");
    assert.deepEqual(calls.cancel, [], tc.name + " 不得打断在飞轮");
    assert.deepEqual(calls.wake, [], tc.name + " 不得唤醒");
    assert.deepEqual(calls.open, [], tc.name + " 不得开场");
  }
});

test("a pinned chat refuses reset and a different workspace without touching its state", async () => {
  const { app, state, calls, dir } = makeApp();
  const cwd = workspaces.normalize(dir);
  const chat = state.ensureChat("feishu", "oc_pin", { name: "固定对象", kind: "p2p" });
  chat.watching = true;
  chat.target = true;
  chat.dsh_session = "session-pin";
  chat.session_pinned = true;
  chat.workspace = cwd;
  chat.session_turns = 3;
  chat.prompt_session = "session-pin";
  state.mergeRecent(chat, [msg("m_pin", Date.now() / 1000)]);
  const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), "im-other-ws-"));
  const other = workspaces.normalize(otherDir);
  assert.notEqual(other, cwd);

  let before = JSON.stringify(state.data);
  let out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_pin" });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "session_pinned");
  assert.equal(JSON.stringify(state.data), before);
  assert.deepEqual(calls.cancel, []);

  out = await app.handle("/api/chat/session/reset", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", workspace: other });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "session_pinned", "reset 的 workspace 也不得绕过固定");
  assert.equal(JSON.stringify(state.data), before);
  assert.deepEqual(calls.cancel, []);

  out = await app.handle("/api/chat/workspace", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", workspace: other });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "session_pinned");
  assert.equal(JSON.stringify(state.data), before);
  assert.deepEqual(calls.cancel, []);

  out = await app.handle("/api/watch", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", name: "固定对象", kind: "p2p",
      watching: true, workspace: other });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "session_pinned");
  assert.equal(JSON.stringify(state.data), before);
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.open, []);

  out = await app.handle("/api/chat/wake", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", workspace: other });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "session_pinned");
  assert.equal(JSON.stringify(state.data), before);
  assert.deepEqual(calls.wake, [], "换工作区拒绝时不得唤醒");

  out = await app.handle("/api/chat/workspace", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", workspace: cwd });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.changed, false);
  assert.equal(chat.workspace, cwd);
  assert.deepEqual(calls.cancel, []);

  out = await app.handle("/api/chat/wake", "POST", null,
    { platform: "feishu", chat_id: "oc_pin" });
  assert.equal(out.body.ok, true, "不带工作区的手动处理照常走固定会话");
  assert.deepEqual(calls.wake, ["oc_pin"]);
});

test("pinning clears a closing duty back to watch", async () => {
  const { app, state, dir } = makeApp();
  const cwd = workspaces.normalize(dir);
  const chat = state.ensureChat("feishu", "oc_pin", { name: "收尾对象", kind: "p2p" });
  chat.watching = true;
  chat.target = true;
  chat.dsh_session = "session-auto";
  chat.workspace = cwd;
  chat.duty.state = "closing";
  chat.duty.decided_at = 100;
  chat.duty.close_at = 200;
  listSessions(app, [sessionRow("session-auto", cwd)]);
  const out = await pinChat(app, { session_id: "session-auto" });
  assert.equal(out.body.ok, true);
  assert.equal(chat.duty.state, "watch");
  assert.equal(chat.duty.close_at, 0);
  assert.match(chat.duty.reason, /固定已有会话/);
});

test("pin survives unwatch, block and rejoin; rejoin still opens the chat", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_pin", { name: "固定对象", kind: "p2p" });
  chat.watching = true;
  chat.target = true;
  chat.timer = 1;
  chat.dsh_session = "session-pin";
  chat.session_pinned = true;

  let out = await app.handle("/api/unwatch", "POST", null,
    { platform: "feishu", chat_id: "oc_pin" });
  assert.equal(out.body.ok, true);
  assert.equal(chat.watching, false);
  assert.equal(chat.session_pinned, true);
  assert.equal(chat.dsh_session, "session-pin");

  out = await app.handle("/api/watch", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", name: "固定对象", kind: "p2p", watching: true });
  assert.equal(out.body.ok, true);
  assert.equal(chat.watching, true);
  assert.equal(chat.session_pinned, true);
  assert.equal(chat.dsh_session, "session-pin");
  assert.deepEqual(calls.open, ["oc_pin"], "重新加入照常在（固定）会话里开场");

  out = await app.handle("/api/chat/block", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", blocked: true });
  assert.equal(out.body.ok, true);
  assert.equal(chat.blocked, true);
  assert.equal(chat.session_pinned, true);
  assert.equal(chat.dsh_session, "session-pin");

  out = await app.handle("/api/chat/block", "POST", null,
    { platform: "feishu", chat_id: "oc_pin", blocked: false });
  assert.equal(out.body.ok, true);
  assert.equal(chat.blocked, false);
  assert.equal(chat.session_pinned, true);
  assert.equal(chat.dsh_session, "session-pin");
});

test("switching mode on a watched chat with no session opens one", async () => {
  const { app, state, calls } = makeApp();
  const chat = state.ensureChat("feishu", "oc_ns", { name: "没有会话", kind: "p2p" });
  chat.watching = true;
  chat.dsh_session = "";
  const out = await app.handle("/api/chat/mode", "POST", null,
    { platform: "feishu", chat_id: "oc_ns", mode: "mention" });
  assert.equal(out.body.ok, true);
  assert.deepEqual(calls.open, ["oc_ns"], "已值守但没绑会话：切模式要补开会话");
  assert.equal(out.body.open.ok, true);
});

test("joining watch on a group defaults to mention mode and starts polling", async () => {
  const { app, state } = makeApp();
  const out = await app.handle("/api/watch", "POST", null, {
    platform: "feishu", chat_id: "oc_g9", name: "示例群", kind: "group", watching: true,
  });
  assert.equal(out.body.ok, true);
  const chat = state.getChat("feishu", "oc_g9");
  assert.equal(chat.watching, true);
  assert.equal(chat.timer, 1, "群加入值守应当真的拉起来");
  assert.equal(chat.wake_mode, "mention", "默认只盯 @我");
  assert.equal(out.body.chat.wake_mode, "mention");
});

test("a failed opening turn never fails the join itself", async () => {
  const { app, state } = makeApp();
  app.turns.open = async () => { throw new Error("session_locked_other_host"); };
  const out = await app.handle("/api/watch", "POST", null, {
    platform: "feishu", chat_id: "oc_half", name: "示例对象 B", kind: "p2p", watching: true,
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.open.ok, false);
  assert.match(out.body.open.reason, /session_locked_other_host/);
  assert.equal(state.getChat("feishu", "oc_half").watching, true, "值守状态已经保存");
});

test("switching a group from off to mention opens a session; re-joining does not", async () => {
  const { app, state, calls } = makeApp();
  await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_g10", name: "示例群", kind: "group", mode: "mention",
  });
  assert.deepEqual(calls.open, ["oc_g10"]);
  const before = state.getChat("feishu", "oc_g10");
  assert.equal(before.watching, true);
  before.dsh_session = "session-g10"; // 真实链路里首次开场会绑定会话；测试夹具替它补上。

  await app.handle("/api/chat/mode", "POST", null, {
    platform: "feishu", chat_id: "oc_g10", mode: "all",
  });
  assert.deepEqual(calls.open, ["oc_g10"], "已有会话的会话再切模式不重复开会话");
});

test("GET /api/logs exposes turn events and never message bodies", async () => {
  const { app, turnLog } = makeApp();
  turnLog.append("wake", { platform: "feishu", chat_id: "oc_abc", turn_id: "t1", count: 1 });
  turnLog.append("cancel", { platform: "feishu", chat_id: "oc_abc", owner: "foreign", reason: "wake" });
  const out = await app.handle("/api/logs", "GET");
  assert.equal(out.status, 200);
  assert.equal(out.body.events.length, 2);
  assert.equal(out.body.events[0].event, "cancel");
  assert.equal(out.body.events[0].owner, "foreign");
  assert.equal(out.body.events[1].event, "wake");
  assert.equal(JSON.stringify(out.body.events).includes("content"), false);
});


test("GET /api/duty exposes candidates and POST /api/duty/triage queues manually", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_duty", { name: "新项目群", kind: "group" });
  chat.duty.member_count = 8;
  let r = await app.handle("/api/duty", "GET");
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(Array.isArray(r.body.items), true);

  r = await app.handle("/api/duty/triage", "POST", null, {
    platform: "feishu", chat_id: "oc_duty",
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(chat.duty.state, "queued");
  assert.equal(chat.duty.trigger, "manual");

  r = await app.handle("/api/duty", "GET");
  assert.equal(r.body.items.some((x) => x.chat_id === "oc_duty"), true);
});

test("join_workspace is exposed and validated through POST /api/config", async () => {
  const { app, state, dir } = makeApp();
  const ws = fs.realpathSync(dir);

  let out = await app.handle("/api/config", "POST", null, { join_workspace: ws });
  assert.equal(out.status, 200);
  assert.equal(out.body.join_workspace, ws);
  assert.equal(state.data.config.join_workspace, ws);

  out = await app.handle("/api/config", "POST", null, { join_workspace: "/不存在/的/目录" });
  assert.equal(out.body.ok, false);
  assert.equal(state.data.config.join_workspace, ws, "非法路径不落库，整次保存拒绝");

  out = await app.handle("/api/config", "POST", null, { join_workspace: "" });
  assert.equal(out.body.join_workspace, "");
  assert.equal(state.data.config.join_workspace, "");
});

test("chat payload summarizes recent messages that did not wake", () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_silent", { name: "客户", kind: "p2p" });
  chat.recent = [
    { msg_id: "a", kind: "fyi", state: "ignored", skip: "no-mention", ts_epoch: 3, content: "" },
    { msg_id: "b", kind: "fyi", state: "ignored", skip: "no-mention", ts_epoch: 2, content: "" },
    { msg_id: "c", kind: "fyi", state: "ignored", skip: "baseline", ts_epoch: 1, content: "" },
    { msg_id: "d", kind: "dm", state: "new", skip: "", ts_epoch: 4, content: "在吗" },
  ];
  const out = app.publicChat(chat);
  assert.deepEqual(out.silent, { count: 2, skip: "no-mention" },
    "baseline 不算静默：刚加入值守的历史消息本来就该忽略");
  assert.equal(out.recent, undefined, "汇总不该把指针整批发给前端");
});

test("thread items carry the skip reason", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_thread_skip", { name: "客户", kind: "p2p" });
  chat.recent = [{ msg_id: "m2", kind: "fyi", state: "ignored", skip: "no-mention",
    ts_epoch: 102, content: "" }];
  const out = await app.handle("/api/thread", "GET",
    new URLSearchParams("platform=feishu&chat_id=oc_thread_skip&limit=5"));
  assert.equal(out.status, 200);
  const item = out.body.items.find((m) => m.msg_id === "m2");
  assert.equal(item.skip, "no-mention");
  assert.deepEqual(out.body.chat.silent, { count: 1, skip: "no-mention" });
});

test("digest reads agent's file and lets the user overwrite it explicitly", async () => {
  const { app, dir } = makeApp();
  const date = "2026-11-17";
  const file = path.join(dir, "digest", `${date}.md`);
  const q = new URLSearchParams(`date=${date}`);

  let out = await app.handle("/api/digest", "GET", q);
  assert.equal(out.status, 200);
  assert.equal(out.body.exists, false);
  assert.equal(out.body.truncated, false);
  assert.equal(fs.existsSync(path.join(dir, "digest")), false, "GET 不预建目录");

  out = await app.handle("/api/digest", "POST", null, { date, text: "# 今天\n- 一条\n" });
  assert.equal(out.status, 200);
  assert.equal(out.body.ok, true);
  assert.equal(out.body.exists, true);
  assert.equal(fs.readFileSync(file, "utf8"), "# 今天\n- 一条\n");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [`${date}.md`], "临时文件不残留");

  out = await app.handle("/api/digest", "GET", q);
  assert.equal(out.body.text, "# 今天\n- 一条\n");
  assert.equal(out.body.mtime, fs.statSync(file).mtimeMs / 1000);

  // agent 在这之后又写了：面板拿旧 mtime 保存必须被拒，文件保持 agent 的版本。
  const base = out.body.mtime;
  const later = (Math.floor(fs.statSync(file).mtimeMs / 1000) + 10);
  fs.utimesSync(file, new Date(later * 1000), new Date(later * 1000));
  out = await app.handle("/api/digest", "POST", null, { date, text: "用户版本", base_mtime: base });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "stale");
  assert.equal(fs.readFileSync(file, "utf8"), "# 今天\n- 一条\n");

  // 面板确认覆盖：带上最新 mtime 再写一次。
  out = await app.handle("/api/digest", "POST", null,
    { date, text: "用户版本", base_mtime: later });
  assert.equal(out.body.ok, true);
  assert.equal(fs.readFileSync(file, "utf8"), "用户版本\n");

  // 空内容 = 清空这一天：删文件而不是留一份空文件。
  out = await app.handle("/api/digest", "POST", null,
    { date, text: "  \n", base_mtime: out.body.mtime });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.exists, false);
  assert.equal(fs.existsSync(file), false);

  out = await app.handle("/api/digest", "GET", q);
  assert.equal(out.body.exists, false);
});

test("digest write rejects bad dates, traversals and oversized text", async () => {
  const { app, dir } = makeApp();
  for (const date of ["2026-13-99", "2026-02-30", "../../etc/passwd", "2026-11-17/../x"]) {
    const out = await app.handle("/api/digest", "POST", null, { date, text: "x" });
    assert.equal(out.status, 200);
    assert.equal(out.body.ok, false, `${date} 必须被拒`);
    assert.equal(out.body.reason, "bad_date");
  }
  const tooBig = "x".repeat(256 * 1024 + 1);
  const out = await app.handle("/api/digest", "POST", null, { date: "2026-11-17", text: tooBig });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "日报超过 256KB");
  assert.equal(fs.existsSync(path.join(dir, "digest")), false, "拒绝时不创建目录、不落盘");

  const notText = await app.handle("/api/digest", "POST", null, { date: "2026-11-17", text: 1 });
  assert.equal(notText.body.ok, false);
  assert.equal(notText.body.reason, "text 必须是字符串");
});

test("an oversized digest is flagged truncated so the panel will not edit it", async () => {
  const { app, dir } = makeApp();
  const date = "2026-11-18";
  const file = path.join(dir, "digest", `${date}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "x".repeat(256 * 1024 + 64));

  const out = await app.handle("/api/digest", "GET", new URLSearchParams(`date=${date}`));
  assert.equal(out.body.exists, true);
  assert.equal(out.body.truncated, true);
  assert.match(out.body.text, /（过长，已截断）$/);
  assert.ok(Buffer.byteLength(out.body.text, "utf8") <= 256 * 1024 + 64,
    "截断后的正文不应把整份大文件带回前端");
});

test("digest stale also covers a file appearing or vanishing between load and save", async () => {
  const { app, dir } = makeApp();
  const date = "2026-11-19";
  const file = path.join(dir, "digest", `${date}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  // 面板加载时空态（base=0），编辑期间 agent 写了第一份：不能直接覆盖。
  fs.writeFileSync(file, "agent 先写\n");
  let out = await app.handle("/api/digest", "POST", null,
    { date, text: "用户版本", base_mtime: 0 });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "stale");
  assert.equal(fs.readFileSync(file, "utf8"), "agent 先写\n");

  // 面板加载到文件后，agent 把整份删了：旧 mtime 也不能把文件复活。
  const base = fs.statSync(file).mtimeMs / 1000;
  fs.unlinkSync(file);
  out = await app.handle("/api/digest", "POST", null,
    { date, text: "用户版本", base_mtime: base });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "stale");
  assert.equal(fs.existsSync(file), false);

  // 不传 base_mtime 才是显式覆盖；调用方自己承担并发风险。
  out = await app.handle("/api/digest", "POST", null, { date, text: "用户版本" });
  assert.equal(out.body.ok, true);
  assert.equal(fs.readFileSync(file, "utf8"), "用户版本\n");
});

test("rights: 群只读写发言权那一段，其余字节不变；stale 拒写；私聊不适用", async () => {
  const { app, state, profiles } = makeApp();
  const chat = state.ensureChat("feishu", "oc_grp", { name: "示例群", kind: "group", target: true });
  profiles.ensureMemory("feishu", chat, "ou_me");

  let out = await app.handle("/api/rights", "GET", { platform: "feishu", chat_id: "oc_grp" });
  assert.equal(out.status, 200);
  assert.equal(out.body.ok, true);
  assert.equal(out.body.applicable, true);
  assert.equal(out.body.custom, false, "没写过 = 默认口径");
  assert.match(out.body.text, /默认：沉默/, "默认口径必须有内容");
  assert.equal(out.body.text, out.body.default_text);
  assert.equal(out.body.title, "## 我在这个群的发言权");

  const file = profiles.pathFor("feishu", "oc_grp", "示例群");
  const before = fs.readFileSync(file, "utf8");
  const head = before.slice(0, before.indexOf("## 我在这个群的发言权"));
  const tail = before.slice(before.indexOf("## 成员与角色"));

  out = await app.handle("/api/rights", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", text: "- 我是谁：跟进人", base_mtime: 0,
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.custom, true);
  const after = fs.readFileSync(file, "utf8");
  assert.equal(after.slice(0, after.indexOf("## 我在这个群的发言权")), head, "标题之前一个字节不改");
  assert.equal(after.slice(after.indexOf("## 成员与角色")), tail, "下一段之后一个字节不改");

  // 过期 base_mtime -> stale，磁盘不动
  out = await app.handle("/api/rights", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", text: "- 改", base_mtime: 1,
  });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "stale");
  assert.equal(fs.readFileSync(file, "utf8"), after);

  // 空正文 = 清空该段，回到默认口径，标题还在
  out = await app.handle("/api/rights", "POST", null, {
    platform: "feishu", chat_id: "oc_grp", text: "  ", base_mtime: 0,
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.custom, false);
  assert.match(out.body.text, /默认：沉默/);
  assert.match(fs.readFileSync(file, "utf8"), /^## 我在这个群的发言权$/m);

  // targets 行带上契约状态
  out = await app.handle("/api/targets", "GET");
  const row = out.body.items.find((t) => t.chat_id === "oc_grp");
  assert.equal(row.rights_custom, false, "默认口径不算「本群改过」");
  assert.equal(row.rights, "", "工作本里那段是空的，默认文本不落盘");

  // 私聊不适用：不设闸门，也不能通过这条路由改名下的工作本
  state.ensureChat("feishu", "oc_dm", { name: "张三", kind: "p2p", target: true });
  out = await app.handle("/api/rights", "GET", { platform: "feishu", chat_id: "oc_dm" });
  assert.equal(out.body.applicable, false);
  out = await app.handle("/api/rights", "POST", null, {
    platform: "feishu", chat_id: "oc_dm", text: "- x", base_mtime: 0,
  });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.reason, "single_chat");
});

test("progress card global config and per-chat tri-state are exposed", async () => {
  const { app, state } = makeApp();
  let out = await app.handle("/api/config", "POST", null, { dsh: { progress_card: true } });
  assert.equal(out.body.dsh.progress_card, true);
  state.ensureChat("feishu", "oc_progress_api", { name: "示例", kind: "p2p" });
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_api", mode: "on",
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.progress_card, true);
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_api", mode: "off",
  });
  assert.equal(out.body.progress_card, false);
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_api", mode: "inherit",
  });
  assert.equal(out.body.progress_card, null);
  out = await app.handle("/api/config", "POST", null, { dsh: { progress_card_group: true } });
  assert.equal(out.body.dsh.progress_card_group, true);
  state.ensureChat("feishu", "oc_progress_group", { name: "群", kind: "group" });
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_group", mode: "on",
  });
  assert.equal(out.body.ok, true);
  assert.equal(out.body.progress_card, true);
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_group", mode: "off",
  });
  assert.equal(out.body.progress_card, false);
  out = await app.handle("/api/chat/progress", "POST", null, {
    platform: "feishu", chat_id: "oc_progress_group", mode: "inherit",
  });
  assert.equal(out.body.progress_card, null);
});

test("im_watch opens a never-synced chat_id and binds its opening session", async () => {
  const { app, state, calls } = makeApp({
    open: (chat) => { chat.dsh_session = "sess_test"; return { ok: true, started: true }; },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_never_synced" });
  assert.equal(out.ok, true);
  assert.equal(out.already, false);
  const chat = state.listChats().find((c) => c.chat_id === "oc_never_synced");
  assert.ok(chat, "state 里生成了这个会话");
  assert.equal(chat.watching, true);
  assert.equal(chat.timer, 1);
  assert.equal(chat.target, true);
  assert.equal(chat.dsh_session, "sess_test");
  assert.equal(calls.poll[0].opts.force, true, "开场前补拉一次");
  assert.equal(calls.open.length, 1);

  const again = await watchViaTool(app, { platform: "feishu", chat: "oc_never_synced" });
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.equal(calls.open.length, 1, "重复调用不重复开场");
});

test("openAfterJoin learns a peer name from the opening probe", async () => {
  const { app, state } = makeApp();
  const chat = state.ensureChat("feishu", "oc_unnamed", { kind: "p2p" });
  chat.recent = [
    { sender_id: "ou_me", sender_name: "我", content: "自己" },
    { sender_id: "ou_peer", sender_name: "示例同事", content: "对方" },
  ];
  const out = await app.openAfterJoin(chat, { reason: "join" });
  assert.equal(out.ok, true);
  assert.equal(chat.name, "示例同事", "占位的 chat_id 名字被对方真名替换");
});
