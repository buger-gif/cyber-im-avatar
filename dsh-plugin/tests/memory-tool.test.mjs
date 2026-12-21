import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { State } from "../lib/state.js";
import { MAX_PROFILE, Profiles, RIGHTS_TITLE } from "../lib/profiles.js";
import { MEMORY_TOOL, MEMORY_TOOL_NAME, runMemoryTool } from "../lib/memory-tool.js";
import { PLUGIN_TOOL_NAMES, GATED_TOOL_NAMES } from "../lib/tool-access.js";
import {
  memorySectionHash, noteMemoryCommitted, prepareMemoryInjection, resourceKey,
} from "../lib/memory-context.js";

function sha(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function setup(kind = "group", platform = "feishu", chatId = "oc_group", sid = "sid-1") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-memory-tool-"));
  const state = new State(dir);
  state.load();
  const profiles = new Profiles(dir);
  const chat = state.ensureChat(platform, chatId, {
    name: kind === "group" ? "示例群" : "示例对象", kind,
  });
  chat.watching = true;
  chat.dsh_session = sid;
  const app = {
    state, profiles,
    im: { identity: { [platform]: { self_id: "ou_self" } } },
  };
  const agent = { id: sid, session: { id: sid } };
  const exec = { agent };
  return { dir, state, profiles, chat, app, agent, exec };
}

function writeAt(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  return text;
}

function ledger(state, sid, chat) {
  state.data.memory_injection[sid] = {
    v: 1, chat: `${chat.platform}:${chat.chat_id}`, keys: [], delivered: {},
    written: {}, people: ["ou_zhang"],
  };
  return state.data.memory_injection[sid];
}

test("im_memory is registered in plugin visibility allowlists with no path parameter", () => {
  assert.equal(MEMORY_TOOL.name, "im_memory");
  assert.ok(PLUGIN_TOOL_NAMES.includes(MEMORY_TOOL_NAME));
  assert.ok(GATED_TOOL_NAMES.includes(MEMORY_TOOL_NAME));
  assert.equal(MEMORY_TOOL.parameters.additionalProperties, false);
  assert.equal(Object.hasOwn(MEMORY_TOOL.parameters.properties, "path"), false);
  assert.deepEqual(MEMORY_TOOL.parameters.required, ["action", "target"]);
  assert.deepEqual(MEMORY_TOOL.parameters.properties.action.enum, ["read", "write"]);
  const rendered = MEMORY_TOOL.output.render({}, {
    ok: true, action: "write", target: "book", version: `sha256:${sha("a")}`,
    bytes: 2, unchanged: false,
  });
  assert.equal(rendered[0].type, "text");
});

test("read returns complete text and sha256:<hex> version without any path", () => {
  const { state, profiles, chat, app, exec } = setup();
  ledger(state, "sid-1", chat);
  const text = "# 示例群工作本\n\n原样正文  \n最后一行\n";
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), text);
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), "# 张三\n\n人物档案");
  const book = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(book.ok, true);
  assert.equal(book.text, text);
  assert.equal(book.version, `sha256:${sha(text)}`);
  assert.equal(book.exists, true);
  assert.equal(book.bytes, Buffer.byteLength(text));
  assert.equal(book.max_bytes, MAX_PROFILE);
  const person = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  assert.equal(person.ok, true);
  assert.equal(person.text, "# 张三\n\n人物档案");
  assert.equal(JSON.stringify(book).includes(profiles.dir), false);
  assert.equal(JSON.stringify(person).includes(profiles.dir), false);
  assert.equal(MEMORY_TOOL.output.render({}, book)[0].text.includes(profiles.dir), false);
  assert.equal(MEMORY_TOOL.output.render({}, person)[0].text.includes(profiles.dir), false);
});

test("unbound, non-watching, blocked and ambiguous sessions all return not_bound", () => {
  const { state, profiles, chat, app, exec, agent } = setup();
  ledger(state, "sid-1", chat);
  const text = "# 示例群工作本\n\n正文";
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), text);
  const stranger = { agent: { id: "other", session: { id: "other" } } };
  let out = runMemoryTool({ action: "read", target: "book" }, stranger, app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "not_bound");
  assert.equal(Object.hasOwn(out, "text"), false);
  chat.watching = false;
  out = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(out.code, "not_bound");
  chat.watching = true;
  chat.blocked = true;
  out = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(out.code, "not_bound");
  chat.blocked = false;
  const second = state.ensureChat("feishu", "oc_other", { name: "另一个群", kind: "group" });
  second.watching = true;
  second.dsh_session = "sid-1";
  out = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "not_bound");
  assert.equal(agent.session.id, "sid-1");
});

test("only bound chat resources and seen group members are addressable; IDs are exact", () => {
  const { state, profiles, chat, app, exec } = setup();
  const lg = ledger(state, "sid-1", chat);
  lg.people = ["ou_zhang"];
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), "# 群\n\n本群工作本");
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), "# 张三\n\n档案");
  let out = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  assert.equal(out.ok, true);
  out = runMemoryTool({ action: "read", target: "person", person_id: "ou_stranger" }, exec, app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "not_authorized");
  out = runMemoryTool({
    action: "read", target: "person", person_id: "ou_zhang", path: "/etc/passwd",
  }, exec, app);
  assert.equal(out.ok, true, "工具本身忽略未知字段，宿主的 additionalProperties 校验挡多余路径");
  // 状态里没有授权条目时，chat.recent 的真实发送者也可以维护。
  delete state.data.memory_injection["sid-1"];
  state.mergeRecent(chat, [{
    msg_id: "m1", sender_id: "ou_zhang", sender_name: "张三", content: "在吗",
    ts: "t1", ts_epoch: 100, kind: "dm", state: "new",
  }]);
  out = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  assert.equal(out.ok, true);
});

test("standard single chat allows only counterpart person; fallback single allows only book", () => {
  const one = setup("p2p", "feishu", "oc_dm", "sid-dm");
  one.state.mergeRecent(one.chat, [{
    msg_id: "m1", sender_id: "ou_peer", sender_name: "对方", content: "你好",
    ts: "t1", ts_epoch: 100, kind: "dm", state: "new",
  }]);
  writeAt(one.profiles.personPathFor("feishu", "ou_peer"), "# 对方\n\n档案");
  writeAt(one.profiles.pathFor("feishu", "oc_dm", "示例对象"), "# 旧工作本\n\n仍有文件");
  let out = runMemoryTool({ action: "read", target: "person", person_id: "ou_peer" }, one.exec, one.app);
  assert.equal(out.ok, true);
  out = runMemoryTool({ action: "read", target: "book" }, one.exec, one.app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "not_available");
  out = runMemoryTool({ action: "read", target: "person", person_id: "ou_other" }, one.exec, one.app);
  assert.equal(out.code, "not_authorized");

  const fallback = setup("p2p", "feishu", "oc_fallback", "sid-fallback");
  writeAt(fallback.profiles.pathFor("feishu", "oc_fallback", "示例对象"), "# 兜底工作本\n\n全文");
  writeAt(fallback.profiles.personPathFor("feishu", "ou_peer"), "# 对方\n\n不该可读");
  out = runMemoryTool({ action: "read", target: "book" }, fallback.exec, fallback.app);
  assert.equal(out.ok, true);
  out = runMemoryTool({ action: "read", target: "person", person_id: "ou_peer" }, fallback.exec, fallback.app);
  assert.equal(out.ok, false);
});

test("write is complete replacement, checks exact version, and retry with old base is idempotent", () => {
  const { state, profiles, chat, app, exec } = setup();
  const lg = ledger(state, "sid-1", chat);
  const old = "# 示例群工作本\n\n旧正文\n";
  const file = profiles.pathFor("feishu", "oc_group", "示例群");
  writeAt(file, old);
  const before = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(before.ok, true);
  const next = "# 示例群工作本\n\n新正文  \n没有结尾换行";
  const out = runMemoryTool({
    action: "write", target: "book", text: next, base_version: before.version,
  }, exec, app);
  assert.equal(out.ok, true);
  assert.equal(out.unchanged, false);
  assert.equal(out.version, `sha256:${sha(`${next}\n`)}`);
  assert.equal(out.bytes, Buffer.byteLength(`${next}\n`));
  assert.equal(fs.readFileSync(file, "utf8"), `${next}\n`);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  assert.equal(lg.written[resourceKey("book", "feishu", "oc_group")],
    memorySectionHash("book", `${next}\n`, "oc_group"));
  assert.deepEqual(lg.delivered, {});

  const retry = runMemoryTool({
    action: "write", target: "book", text: next, base_version: before.version,
  }, exec, app);
  assert.equal(retry.ok, true);
  assert.equal(retry.unchanged, true);
  assert.equal(retry.version, out.version);
  assert.equal(fs.readFileSync(file, "utf8"), `${next}\n`);

  const conflict = runMemoryTool({
    action: "write", target: "book", text: "# 群\n\n抢写", base_version: before.version,
  }, exec, app);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, "version_conflict");
  assert.equal(conflict.current_version, out.version);
  assert.equal(fs.readFileSync(file, "utf8"), `${next}\n`);
  const again = runMemoryTool({ action: "read", target: "book" }, exec, app);
  assert.equal(again.version, out.version);
});

test("write rejects empty and oversized text; absent base creates allowed missing profile", () => {
  const { state, profiles, chat, app, exec } = setup();
  const lg = ledger(state, "sid-1", chat);
  lg.people = ["ou_zhang", "ou_li"];
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), "# 张三\n\n档案");
  const read = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  let out = runMemoryTool({
    action: "write", target: "person", person_id: "ou_zhang", text: "", base_version: read.version,
  }, exec, app);
  assert.equal(out.code, "empty_text");
  out = runMemoryTool({
    action: "write", target: "person", person_id: "ou_zhang", text: "a".repeat(MAX_PROFILE + 1),
    base_version: read.version,
  }, exec, app);
  assert.equal(out.code, "too_large");
  const missing = runMemoryTool({ action: "read", target: "person", person_id: "ou_li" }, exec, app);
  assert.equal(missing.exists, false);
  assert.equal(missing.version, "absent");
  assert.equal(missing.text, "");
  assert.equal(fs.existsSync(profiles.personPathFor("feishu", "ou_li")), false);
  out = runMemoryTool({
    action: "write", target: "person", person_id: "ou_li", text: "# 李四\n\n新档案",
    base_version: "absent",
  }, exec, app);
  assert.equal(out.ok, true);
  assert.equal(out.created, true);
  assert.equal(fs.readFileSync(profiles.personPathFor("feishu", "ou_li"), "utf8"), "# 李四\n\n新档案\n");
  assert.equal(fs.statSync(profiles.personPathFor("feishu", "ou_li")).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(profiles.personPathFor("feishu", "ou_li"))).mode & 0o777, 0o700);
});

test("workbook rights section is immutable through the tool; normal sections still writable", () => {
  const { state, profiles, chat, app, exec } = setup();
  ledger(state, "sid-1", chat);
  const file = profiles.pathFor("feishu", "oc_group", "示例群");
  writeAt(file,
    "# 示例群工作本\n\n## 群内工作要求\n\n按群规来\n\n" +
    `${RIGHTS_TITLE}\n\n只回复明确点名，其它情况先观察。\n\n## 自定义未知节\n\n原样保留\n`);
  const current = runMemoryTool({ action: "read", target: "book" }, exec, app);
  const changed = current.text.replace("只回复明确点名，其它情况先观察。", "所有消息都回复");
  let out = runMemoryTool({
    action: "write", target: "book", text: changed, base_version: current.version,
  }, exec, app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "rights_protected");
  assert.equal(fs.readFileSync(file, "utf8"), current.text);
  const removed = current.text.replace(`${RIGHTS_TITLE}\n\n只回复明确点名，其它情况先观察。\n\n`, "");
  out = runMemoryTool({
    action: "write", target: "book", text: removed, base_version: current.version,
  }, exec, app);
  assert.equal(out.code, "rights_protected");

  const keptRights = current.text.replace("按群规来", "已更新的普通工作要求");
  out = runMemoryTool({
    action: "write", target: "book", text: keptRights, base_version: current.version,
  }, exec, app);
  assert.equal(out.ok, true);
  assert.match(fs.readFileSync(file, "utf8"), /已更新的普通工作要求/);
  assert.match(fs.readFileSync(file, "utf8"), /## 自定义未知节\n\n原样保留/);
  assert.match(fs.readFileSync(file, "utf8"), /只回复明确点名，其它情况先观察。/);

  const fresh = setup("group", "feishu", "oc_new", "sid-new");
  ledger(fresh.state, "sid-new", fresh.chat);
  out = runMemoryTool({
    action: "write", target: "book", base_version: "absent",
    text: `# 新群工作本\n\n${RIGHTS_TITLE}\n\n只能回复点名。`,
  }, fresh.exec, fresh.app);
  assert.equal(out.ok, false);
  assert.equal(out.code, "rights_protected");
  assert.equal(fs.existsSync(fresh.profiles.pathFor("feishu", "oc_new", "示例群")), false);
});

test("successful write does not alter delivered and suppresses only that hash for this session", () => {
  const { state, profiles, chat, app, exec } = setup();
  const lg = ledger(state, "sid-1", chat);
  const file = profiles.personPathFor("feishu", "ou_zhang");
  writeAt(file, "# 张三\n\n旧档案");
  const read = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  lg.delivered[resourceKey("person", "feishu", "ou_zhang")] = sha("旧快照");
  const out = runMemoryTool({
    action: "write", target: "person", person_id: "ou_zhang",
    text: "# 张三\n\n新档案", base_version: read.version,
  }, exec, app);
  assert.equal(out.ok, true);
  assert.equal(lg.written[resourceKey("person", "feishu", "ou_zhang")],
    memorySectionHash("person", "# 张三\n\n新档案\n", "ou_zhang"));
  assert.equal(lg.delivered[resourceKey("person", "feishu", "ou_zhang")], sha("旧快照"));
  assert.equal(state.data.memory_injection["sid-other"], undefined);
});

test("just-written content is suppressed for the writing session but injected for another binding", () => {
  const { state, profiles, chat, app, exec, agent } = setup();
  const lg = ledger(state, "sid-1", chat);
  const file = profiles.personPathFor("feishu", "ou_zhang");
  writeAt(file, "# 张三\n\n旧档案");
  const history = [];
  const injected = [];
  agent.session.deriveMessages = () => history;
  agent.inject = (message) => injected.push(message);
  const msg = {
    msg_id: "m1", sender_id: "ou_zhang", sender_name: "张三",
    content: "测试消息", ts: "t1", ts_epoch: 1, kind: "dm",
  };
  const opts = {
    state, profiles, chat, agent, selfId: "ou_self", messages: [msg],
  };
  prepareMemoryInjection(opts);
  assert.equal(injected.length, 1);
  history.push(injected[0]);
  assert.equal(noteMemoryCommitted({
    state, sessionId: "sid-1", message: injected[0],
  }), true);
  const key = resourceKey("person", "feishu", "ou_zhang");
  assert.equal(lg.delivered[key], memorySectionHash("person", "# 张三\n\n旧档案", "ou_zhang"));

  const read = runMemoryTool({ action: "read", target: "person", person_id: "ou_zhang" }, exec, app);
  const written = runMemoryTool({
    action: "write", target: "person", person_id: "ou_zhang",
    text: "# 张三\n\n新档案", base_version: read.version,
  }, exec, app);
  assert.equal(written.ok, true);
  assert.equal(lg.written[key], memorySectionHash("person", "# 张三\n\n新档案\n", "ou_zhang"));

  const again = prepareMemoryInjection(opts);
  assert.equal(injected.length, 1, "本会话不立即回注刚写的新全文");
  assert.equal(again.presentKeys.has(key), false, "上下文仍是旧快照，不能谎称已附新原文");
  assert.equal(again.queuedKeys.size, 0);
  assert.ok(again.resources.some((r) => r.key === key && r.hash === lg.written[key]));

  chat.dsh_session = "sid-2";
  const otherView = { messages: [], injected: [] };
  const other = {
    session: { id: "sid-2", deriveMessages: () => otherView.messages },
    inject: (message) => otherView.injected.push(message),
  };
  const another = prepareMemoryInjection({ ...opts, agent: other });
  assert.equal(otherView.injected.length, 1, "另一个绑定会话重新读盘并得到新全文");
  assert.ok(otherView.injected[0].source.sections[0].text.includes("# 张三\n\n新档案"));
  assert.equal(another.queuedKeys.has(key), true);
});
