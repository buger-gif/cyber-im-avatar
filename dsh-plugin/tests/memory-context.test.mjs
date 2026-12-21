import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { State, normalizeMemoryInjection } from "../lib/state.js";
import { Profiles } from "../lib/profiles.js";
import {
  MEMORY_INJECTION_BUDGET, MEMORY_SOURCE_FORM, MEMORY_SOURCE_KIND, MEMORY_SOURCE_ORIGIN,
  afterCompactionInjection, noteMemoryCommitted, prepareMemoryInjection, resourceKey,
  takePendingMemoryInjection,
} from "../lib/memory-context.js";

function sha(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function setup(kind = "group", platform = "feishu", chatId = "oc_group") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-memctx-"));
  const state = new State(dir);
  state.load();
  const profiles = new Profiles(dir);
  const chat = state.ensureChat(platform, chatId, {
    name: kind === "group" ? "示例群" : "示例对象", kind,
  });
  chat.watching = true;
  return { dir, state, profiles, chat };
}

function writeAt(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  return text;
}

function agentFor(sid) {
  const view = { messages: [], injected: [] };
  const agent = {
    id: sid,
    session: { id: sid, deriveMessages: () => view.messages },
    inject(message) { view.injected.push(message); },
  };
  return { agent, view };
}

function messages(...ids) {
  return ids.map((id, i) => ({
    msg_id: `m${i}`, sender_id: id, sender_name: id === "ou_self" ? "本人" : "成员",
    content: "测试消息", ts: `t${i}`, ts_epoch: 100 + i, kind: "dm",
  }));
}

test("prepare injects workbook first and then up to five people, with complete original text", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-1";
  const bookText = "# 示例群工作本\n\n原文里有尾随空格  \n## 自己写的节\n不改一字";
  const zhangText = "# 张三\n\n偏好短句。\n## 历史结论\n最后一行";
  const book = writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), bookText);
  const zhang = writeAt(profiles.personPathFor("feishu", "ou_zhang"), zhangText);
  const li = writeAt(profiles.personPathFor("feishu", "ou_li"), "# 李四\n\n另一位成员");
  const { agent, view } = agentFor("sid-1");
  const result = prepareMemoryInjection({
    state, profiles, chat, agent, selfId: "ou_self",
    messages: messages("ou_zhang", "ou_li", "ou_self", "ou_zhang"),
  });
  assert.equal(view.injected.length, 1);
  const message = view.injected[0];
  assert.equal(message.role, "user");
  assert.equal(message.source.kind, MEMORY_SOURCE_KIND);
  assert.equal(message.source.origin, MEMORY_SOURCE_ORIGIN);
  assert.equal(message.source.form, MEMORY_SOURCE_FORM);
  assert.deepEqual(message.source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_group"),
    resourceKey("person", "feishu", "ou_zhang"),
    resourceKey("person", "feishu", "ou_li"),
  ]);
  assert.deepEqual(message.source.sections.map((s) => s.text), [
    `【会话工作本 · 示例群工作本】\n${bookText}\n`,
    `【人物档案 · 张三 · ou_zhang】\n${zhangText}\n`,
    `【人物档案 · 李四 · ou_li】\n${li}\n`,
  ]);
  for (const section of message.source.sections) {
    assert.ok(section.text.startsWith("【"));
    assert.ok(section.text.endsWith("\n"));
  }
  assert.ok(message.content[0].text.includes(bookText));
  assert.ok(message.content[0].text.includes(zhangText));
  assert.ok(message.content[0].text.includes(li));
  assert.equal(result.presentKeys.size, 0, "刚排队尚未提交，不算已送达");
  assert.deepEqual([...result.queuedKeys], message.source.sections.map((s) => s.name));
  const ledger = state.data.memory_injection["sid-1"];
  assert.equal(ledger.chat, "feishu:oc_group");
  assert.deepEqual(ledger.keys, message.source.sections.map((s) => s.name));
  assert.deepEqual(ledger.delivered, {});
  assert.equal(JSON.stringify(ledger).includes("偏好短句"), false, "state 不保存正文");
});

test("delivery is confirmed only by user/message post-commit and re-read by projection", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-2";
  const bookPath = profiles.pathFor("feishu", "oc_group", "示例群");
  const oldText = "# 示例群工作本\n\n旧版本";
  const newText = "# 示例群工作本\n\n新版本";
  writeAt(bookPath, oldText);
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), "# 张三\n\n档案");
  const { agent, view } = agentFor("sid-2");
  const opts = {
    state, profiles, chat, agent, selfId: "ou_self", messages: messages("ou_zhang"),
  };
  prepareMemoryInjection(opts);
  const first = view.injected[0];
  assert.equal(noteMemoryCommitted({
    state, sessionId: "sid-2", message: { source: { kind: "user", form: "text" } },
  }), false);
  assert.deepEqual(state.data.memory_injection["sid-2"].delivered, {});
  assert.equal(noteMemoryCommitted({ state, sessionId: "sid-2", message: first }), true);
  assert.equal(state.data.memory_injection["sid-2"].delivered[resourceKey("book", "feishu", "oc_group")], sha(first.source.sections[0].text));

  view.messages.push(first);
  const again = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 1, "真实投影确认后不再重复注入");
  assert.equal(again.presentKeys.has(resourceKey("book", "feishu", "oc_group")), true);
  assert.equal(again.presentKeys.has(resourceKey("person", "feishu", "ou_zhang")), true);

  // 文件换了新内容：提交前不删旧路径；队列只发新哈希那份。
  writeAt(bookPath, newText);
  const changed = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 2);
  assert.deepEqual(view.injected[1].source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_group"),
  ]);
  assert.equal(changed.presentKeys.has(resourceKey("book", "feishu", "oc_group")), false);
  assert.equal(changed.presentKeys.has(resourceKey("person", "feishu", "ou_zhang")), true);

  // 新版本提交后，再把文件改回旧值；历史里有旧快照也不能误判为已送达。
  view.messages.push(view.injected[1]);
  noteMemoryCommitted({ state, sessionId: "sid-2", message: view.injected[1] });
  writeAt(bookPath, oldText);
  const reverted = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 3);
  assert.ok(view.injected[2].source.sections[0].text.includes(oldText));
  assert.equal(reverted.presentKeys.has(resourceKey("book", "feishu", "oc_group")), false);
  assert.deepEqual(view.injected[2].source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_group"),
  ]);

  // 有 deriveMessages 但本轮读失败时，持久 delivered 不能冒充仍在上下文。
  view.messages = null;
  const beforeUnavailable = view.injected.length;
  const unavailable = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, beforeUnavailable + 1);
  assert.equal(unavailable.presentKeys.size, 0);
  assert.deepEqual(view.injected[beforeUnavailable].source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_group"),
    resourceKey("person", "feishu", "ou_zhang"),
  ]);
});

test("budget is deterministic: first oversized remaining resource stops selection", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-budget";
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), `# 大本\n${"B".repeat(20000)}`);
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), `# 张三\n${"Z".repeat(5000)}`);
  writeAt(profiles.personPathFor("feishu", "ou_small"), "# 小档案\n短");
  const { agent, view } = agentFor("sid-budget");
  const result = prepareMemoryInjection({
    state, profiles, chat, agent, selfId: "ou_self",
    messages: messages("ou_zhang", "ou_small"),
  });
  assert.equal(view.injected.length, 1);
  assert.deepEqual(view.injected[0].source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_group"),
  ]);
  const bytes = view.injected[0].source.sections.reduce((n, s) => n + Buffer.byteLength(s.text), 0);
  assert.ok(bytes <= MEMORY_INJECTION_BUDGET);
  assert.equal(result.queuedKeys.has(resourceKey("person", "feishu", "ou_small")), false);
  assert.deepEqual(state.data.memory_injection["sid-budget"].keys, [
    resourceKey("book", "feishu", "oc_group"),
    resourceKey("person", "feishu", "ou_zhang"),
    resourceKey("person", "feishu", "ou_small"),
  ], "未选中的候选仍留在 keys，供压缩/后续恢复");
});

test("missing resources are skipped and never created; unavailable host leaves old paths alone", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-missing";
  const { agent, view } = agentFor("sid-missing");
  const result = prepareMemoryInjection({
    state, profiles, chat, agent, selfId: "ou_self", messages: messages("ou_zhang"),
  });
  assert.equal(view.injected.length, 0);
  assert.equal(result.queuedKeys.size, 0);
  assert.equal(fs.existsSync(profiles.root), false, "自动注入不 ensure 目录或文件");

  const old = { id: "sid-old", session: { id: "sid-old" } };
  const oldState = new State(fs.mkdtempSync(path.join(os.tmpdir(), "im-memctx-old-")));
  oldState.load();
  const oldChat = oldState.ensureChat("feishu", "oc_old", { name: "旧宿主", kind: "group" });
  oldChat.watching = true;
  oldChat.dsh_session = "sid-old";
  const unavailable = prepareMemoryInjection({
    state: oldState, profiles: new Profiles(oldState.dir), chat: oldChat, agent: old,
    selfId: "", messages: messages("ou_zhang"),
  });
  assert.equal(unavailable.presentKeys.size, 0);
  assert.equal(unavailable.queuedKeys.size, 0);
  assert.deepEqual(oldState.data.memory_injection, {});

  const injectOnly = { id: "sid-inject-only", session: { id: "sid-inject-only" },
    inject() { throw new Error("缺少 deriveMessages 时不应 inject"); } };
  const injectOnlyChat = oldState.ensureChat("feishu", "oc_inject_only", { name: "旧宿主", kind: "group" });
  injectOnlyChat.watching = true;
  injectOnlyChat.dsh_session = "sid-inject-only";
  const partial = prepareMemoryInjection({
    state: oldState, profiles: new Profiles(oldState.dir), chat: injectOnlyChat, agent: injectOnly,
    selfId: "", messages: messages("ou_zhang"),
  });
  assert.equal(partial.queuedKeys.size, 0);
  assert.deepEqual(oldState.data.memory_injection, {});
});

test("single chat injects only the counterpart archive; p2p fallback injects only the workbook", () => {
  const one = setup("p2p", "feishu", "oc_dm");
  one.chat.dsh_session = "sid-dm";
  // chatPersonId 看 chat.recent（真实入站消息由 mergeRecent 落在这里）。
  one.state.mergeRecent(one.chat, messages("ou_peer"));
  writeAt(one.profiles.personPathFor("feishu", "ou_peer"), "# 对方\n\n人物档案全文");
  writeAt(one.profiles.pathFor("feishu", "oc_dm", "示例对象"), "# 旧工作本\n\n不注入");
  const dm = agentFor("sid-dm");
  prepareMemoryInjection({
    state: one.state, profiles: one.profiles, chat: one.chat, agent: dm.agent,
    selfId: "ou_self", messages: messages("ou_peer"),
  });
  assert.equal(dm.view.injected.length, 1);
  assert.deepEqual(dm.view.injected[0].source.sections.map((s) => s.name), [
    resourceKey("person", "feishu", "ou_peer"),
  ]);

  const fallback = setup("p2p", "feishu", "oc_no_person");
  fallback.chat.dsh_session = "sid-fallback";
  writeAt(fallback.profiles.pathFor("feishu", "oc_no_person", "示例对象"), "# 兜底工作本\n\n全文");
  writeAt(fallback.profiles.personPathFor("feishu", "ou_peer"), "# 对方\n\n不该被注入");
  const fb = agentFor("sid-fallback");
  prepareMemoryInjection({
    state: fallback.state, profiles: fallback.profiles, chat: fallback.chat, agent: fb.agent,
    selfId: "ou_self", messages: messages("ou_peer"),
  });
  assert.equal(fb.view.injected.length, 1);
  assert.deepEqual(fb.view.injected[0].source.sections.map((s) => s.name), [
    resourceKey("book", "feishu", "oc_no_person"),
  ]);
});

test("after successful compaction: missing resources are re-read and only gaps re-injected", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-compact";
  const bookPath = profiles.pathFor("feishu", "oc_group", "示例群");
  writeAt(bookPath, "# 示例群工作本\n\n旧工作本");
  writeAt(profiles.personPathFor("feishu", "ou_zhang"), "# 张三\n\n旧档案");
  writeAt(profiles.personPathFor("feishu", "ou_li"), "# 李四\n\n李档案");
  const { agent, view } = agentFor("sid-compact");
  const opts = {
    state, profiles, chat, agent, selfId: "ou_self",
    messages: messages("ou_zhang", "ou_li"),
  };
  prepareMemoryInjection(opts);
  const first = view.injected[0];
  view.messages.push(first);
  noteMemoryCommitted({ state, sessionId: "sid-compact", message: first });
  const ledger = state.data.memory_injection["sid-compact"];
  const keys = [...ledger.keys];

  // 压缩后 projection 只剩张三的人物档案；工作本文件还更新了，李四没被保留。
  writeAt(bookPath, "# 示例群工作本\n\n新工作本");
  const kept = {
    source: {
      kind: MEMORY_SOURCE_KIND, origin: MEMORY_SOURCE_ORIGIN, form: MEMORY_SOURCE_FORM,
      sections: [first.source.sections[1]],
    },
  };
  view.messages = [kept];
  const result = afterCompactionInjection({
    state, profiles, chat, agent, selfId: "ou_self",
  });
  assert.deepEqual(result.injected, [
    resourceKey("book", "feishu", "oc_group"), resourceKey("person", "feishu", "ou_li"),
  ]);
  assert.equal(view.injected.length, 2);
  assert.deepEqual(view.injected[1].source.sections.map((s) => s.name), result.injected);
  assert.ok(view.injected[1].source.sections[0].text.includes("新工作本"));
  assert.deepEqual(Object.keys(ledger.delivered), [resourceKey("person", "feishu", "ou_zhang")]);
  assert.deepEqual(ledger.written, {});
  assert.deepEqual(ledger.keys, keys, "压缩恢复保持原来的顺序与候选全集");
  assert.equal(ledger.keys.length, 3);
});

test("prepare skips a snapshot already pending at the same hash and keeps paths conservative", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-pending";
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), "# 示例群工作本\n\n旧工作本");
  const inbox = {
    nextStep: [], nextTurn: [],
    remove(id) {
      for (const list of [this.nextStep, this.nextTurn]) {
        const at = list.findIndex((m) => m?.id === id);
        if (at >= 0) { list.splice(at, 1); return true; }
      }
      return false;
    },
  };
  const view = { messages: [], injected: [] };
  const agent = {
    id: "sid-pending", session: { id: "sid-pending", deriveMessages: () => view.messages },
    inbox,
    inject(message) { view.injected.push(message); inbox.nextStep.push(message); },
  };
  const opts = { state, profiles, chat, agent, selfId: "ou_self", messages: [] };
  const first = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 1);
  assert.deepEqual([...first.queuedKeys], [resourceKey("book", "feishu", "oc_group")]);

  // 还是同一 hash 的待投快照：不排第二份，presentKeys 仍为空（尚未提交不能删路径）。
  const again = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 1);
  assert.equal(inbox.nextStep.length, 1);
  assert.equal(again.presentKeys.size, 0);
  assert.equal(again.queuedKeys.has(resourceKey("book", "feishu", "oc_group")), true);

  // 多个不同版本的待投快照中，当前哈希只要命中任意一份就仍算已排队（不能看最后一份）。
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), "# 示例群工作本\n\n新工作本");
  const changed = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 2);
  assert.deepEqual([...changed.queuedKeys], [resourceKey("book", "feishu", "oc_group")]);
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), "# 示例群工作本\n\n旧工作本");
  const reverted = prepareMemoryInjection(opts);
  assert.equal(view.injected.length, 2, "旧哈希仍在待投队列，不能因最后一份是新哈希再排一次");
  assert.deepEqual([...reverted.queuedKeys], [resourceKey("book", "feishu", "oc_group")]);
  assert.equal(inbox.nextStep.length, 2);

  // 非本插件来源不能被搬；重复的同一份快照被移除；每个不同哈希只交回一份。
  const foreign = { id: "foreign", role: "user", content: [], source: { kind: "user", form: "text" } };
  inbox.nextStep.unshift(foreign, inbox.nextStep[0]);
  const moved = takePendingMemoryInjection(agent);
  assert.equal(moved.length, 2);
  assert.deepEqual(inbox.nextStep.map((m) => m.id), ["foreign"]);
  assert.deepEqual(moved[0].source.sections, view.injected[0].source.sections);
  assert.deepEqual(moved[1].source.sections, view.injected[1].source.sections);
});

test("after compaction, a queued gap is not queued again by the next payload", () => {
  const { state, profiles, chat } = setup();
  chat.dsh_session = "sid-manual-compact";
  writeAt(profiles.pathFor("feishu", "oc_group", "示例群"), "# 示例群工作本\n\n完整工作本");
  const inbox = { nextStep: [], nextTurn: [], remove() { return false; } };
  const view = { messages: [], injected: [] };
  const agent = {
    id: "sid-manual-compact",
    session: { id: "sid-manual-compact", deriveMessages: () => view.messages },
    inbox,
    inject(message) { view.injected.push(message); inbox.nextStep.push(message); },
  };
  const opts = { state, profiles, chat, agent, selfId: "ou_self", messages: [] };
  prepareMemoryInjection(opts);
  const first = view.injected[0];
  inbox.nextStep.shift(); // 宿主认领并提交第一份（claimed 已不在队列）
  view.messages = [first];
  noteMemoryCommitted({ state, sessionId: "sid-manual-compact", message: first });

  // 空闲手动压缩：原文从 projection 消失，afterCompaction 在 next-step 排回一份。
  view.messages = [];
  const result = afterCompactionInjection(opts);
  assert.equal(result.injected.length, 1);
  assert.equal(inbox.nextStep.length, 1);
  const queueBefore = inbox.nextStep.length;
  const again = prepareMemoryInjection(opts);
  assert.equal(inbox.nextStep.length, queueBefore, "下一次载荷不能重复排同一份");
  assert.equal(view.injected.length, 2, "原始提交一份 + 压缩后唯一补排一份");
  assert.equal(again.presentKeys.size, 0);
  assert.equal(again.queuedKeys.has(resourceKey("book", "feishu", "oc_group")), true);
});

test("ledger normalization accepts only whitelist shape and loads old state unchanged", () => {
  const goodHash = sha("x");
  const input = {
    good: {
      v: 1, chat: "feishu:oc_a", keys: ["book:feishu:oc_a", "book:feishu:oc_a", "x"],
      delivered: { a: goodHash, bad: "not-a-hash" },
      written: { b: goodHash }, people: ["ou_a", "ou_a", "ou_b"],
      secret: "should not survive",
    },
    bad: { v: 2, chat: "feishu:oc_a", keys: ["x"] },
    arr: [],
  };
  const normalized = normalizeMemoryInjection(input);
  assert.deepEqual(Object.keys(normalized), ["good"]);
  assert.deepEqual(normalized.good, {
    v: 1, chat: "feishu:oc_a", keys: ["book:feishu:oc_a", "x"],
    delivered: { a: goodHash }, written: { b: goodHash }, people: ["ou_a", "ou_b"],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-memctx-state-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ version: 2, chats: {} }));
  const old = new State(dir);
  old.load();
  assert.deepEqual(old.data.memory_injection, {});
  old.data.memory_injection = normalized;
  old.save();
  const again = new State(dir);
  again.load();
  assert.deepEqual(again.data.memory_injection, normalized);
});
