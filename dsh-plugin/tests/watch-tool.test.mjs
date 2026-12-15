import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import test from "node:test";

import { resolveWatchTarget, watchViaTool } from "../lib/watch-tool.js";

const WS = fs.realpathSync(os.tmpdir());

const CHATS = [
  { platform: "feishu", chat_id: "oc_demo_a", name: "示例对象 A", kind: "p2p" },
  { platform: "feishu", chat_id: "oc_demo_b", name: "示例对象 B", kind: "p2p" },
  { platform: "feishu", chat_id: "oc_demo_group", name: "示例项目群", kind: "group" },
  { platform: "wecom", chat_id: "wm_demo_a", name: "示例对象 A", kind: "p2p" },
];

function fakeApp(overrides = {}) {
  const calls = { watch: [] };
  const app = {
    supported: (p) => ["feishu", "wecom", "dingtalk"].includes(p),
    state: { data: { paused: false }, listChats: () => CHATS },
    watchChat: async (...args) => {
      calls.watch.push(args);
      return { ok: true, already: false, chat: { name: "示例对象 A" }, open: { ok: true } };
    },
    ...overrides,
  };
  return { app, calls };
}

test("resolve: chat_id wins, then exact name, then case-insensitive, then substring", () => {
  assert.equal(resolveWatchTarget(CHATS, { query: "oc_demo_b" }).chat.chat_id, "oc_demo_b");
  assert.equal(resolveWatchTarget(CHATS, { query: "示例对象 B", kind: "p2p" }).chat.chat_id, "oc_demo_b");
  assert.equal(resolveWatchTarget(CHATS, { query: "示例对象 b", kind: "p2p" }).chat.chat_id, "oc_demo_b");
  assert.equal(resolveWatchTarget(CHATS, { query: "项目群" }).chat.chat_id, "oc_demo_group");
});

test("resolve: ambiguous names return candidates instead of guessing", () => {
  const r = resolveWatchTarget(CHATS, { query: "示例对象 A" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "ambiguous");
  assert.equal(r.candidates.length, 2, "飞书与企微各一个");
  assert.match(r.candidates[0], /私聊 · (oc|wm)_demo_a/);
});

test("resolve: kind mismatch and unknown names are explicit", () => {
  const mismatch = resolveWatchTarget(CHATS, { query: "oc_demo_group", kind: "p2p" });
  assert.equal(mismatch.reason, "kind_mismatch");
  assert.equal(mismatch.actual_kind, "group");
  assert.equal(resolveWatchTarget(CHATS, { query: "不存在的会话" }).reason, "not_found");
  assert.equal(resolveWatchTarget(CHATS, { query: "示" }).reason, "not_found", "单字不走子串");
});

test("tool: resolves a known p2p and calls the same watchChat with reason=tool", async () => {
  const { app, calls } = fakeApp();
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, true);
  assert.equal(out.chat_id, "oc_demo_a");
  assert.equal(out.name, "示例对象 A");
  assert.deepEqual(calls.watch, [["feishu", "oc_demo_a", {
    reason: "tool", name: "示例对象 A", kind: "p2p", workspace: "",
  }]]);
});

test("tool: unbound chat takes the configured join workspace", async () => {
  const { app, calls } = fakeApp({
    state: {
      data: { paused: false, config: { join_workspace: WS } },
      listChats: () => CHATS,
    },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, true);
  assert.equal(calls.watch[0][2].workspace, WS);
});

test("tool: an already bound chat is not rebound", async () => {
  const { app, calls } = fakeApp({
    state: {
      data: { paused: false, config: { join_workspace: WS } },
      listChats: () => [
        { platform: "feishu", chat_id: "oc_demo_a", name: "示例对象 A", kind: "p2p", workspace: "/Users/me/old" },
      ],
    },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, true);
  assert.equal(calls.watch[0][2].workspace, "", "已绑定的会话不覆盖");
});

test("tool: ambiguous, blocked, paused and unsupported all fail with a reason", async () => {
  const { app } = fakeApp({
    state: { data: { paused: false }, listChats: () => [
      ...CHATS,
      { platform: "feishu", chat_id: "oc_demo_a2", name: "示例对象 A", kind: "p2p" },
    ] },
  });
  assert.equal((await watchViaTool(app, { platform: "feishu", chat: "示例对象 A" })).reason,
    "ambiguous");
  assert.equal((await watchViaTool(app, { platform: "feishu", chat: "不存在" })).reason,
    "not_found");
  assert.equal((await watchViaTool(app, { platform: "feishu", chat: "" })).reason,
    "bad_request");
  assert.equal((await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a", kind: "person" })).reason,
    "bad_request", "非法 kind 不能静默忽略");
  assert.equal((await watchViaTool(app, { platform: "slack", chat: "oc_demo_a" })).reason,
    "unsupported");

  const blocked = fakeApp({
    state: { data: { paused: false }, listChats: () => [{
      platform: "feishu", chat_id: "oc_demo_blocked", name: "示例对象 C", kind: "p2p", blocked: true,
    }] },
  });
  assert.equal((await watchViaTool(blocked.app, { platform: "feishu", chat: "oc_demo_blocked" })).reason,
    "blocked");

  const paused = fakeApp({ state: { data: { paused: true }, listChats: () => CHATS } });
  assert.equal((await watchViaTool(paused.app, { platform: "feishu", chat: "oc_demo_a" })).reason,
    "paused");
});

test("tool: an open failure still opens watch and is reported in the hint", async () => {
  const { app } = fakeApp({
    watchChat: async () => ({
      ok: true, already: false, chat: { name: "示例对象 A" },
      open: { ok: false, reason: "host_unavailable" },
    }),
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, true);
  assert.match(out.hint, /值守已开，但开场会话没起来：host_unavailable/);
});

test("tool: watchChat throwing becomes a tool refusal, not an exception", async () => {
  const { app } = fakeApp({ watchChat: async () => { throw new Error("宿主没装"); } });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, false);
  assert.equal(out.reason, "watch_failed");
  assert.match(out.hint, /宿主没装/);
});

test("tool: an unsynced exact chat_id opens directly without the local list", async () => {
  const { app, calls } = fakeApp({
    im: {
      adapter: () => ({
        async getChatInfo(id) {
          return { ok: true, chat_id: id, kind: "group", name: "未同步项目群", mode: "group" };
        },
      }),
    },
    watchChat: async (...args) => {
      calls.watch.push(args);
      return { ok: true, already: false, chat: { name: "未同步项目群" }, open: { ok: true } };
    },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_never_synced" });
  assert.equal(out.ok, true);
  assert.equal(out.chat_id, "oc_never_synced");
  assert.deepEqual(calls.watch, [["feishu", "oc_never_synced", {
    reason: "tool", name: "未同步项目群", kind: "group", workspace: "",
  }]]);
});

test("tool: chat metadata kind wins over the p2p default", async () => {
  const { app } = fakeApp({
    im: {
      adapter: () => ({
        async getChatInfo() {
          return { ok: true, kind: "group", name: "群", mode: "group" };
        },
      }),
    },
  });
  assert.equal((await watchViaTool(app, {
    platform: "feishu", chat: "oc_never_synced", kind: "p2p",
  })).reason, "kind_mismatch");
});

test("tool: a feishu ou_ open_id is normalized to the verified p2p chat", async () => {
  const { app, calls } = fakeApp({
    im: {
      adapter: () => ({
        async resolveUserChat(id) {
          return { ok: true, found: true, chat_id: "oc_peer", name: "示例同事", verified: true };
        },
      }),
    },
    watchChat: async (...args) => {
      calls.watch.push(args);
      return { ok: true, already: false, chat: { name: "示例同事" }, open: { ok: true } };
    },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "ou_demo_peer" });
  assert.equal(out.ok, true);
  assert.equal(out.chat_id, "oc_peer");
  assert.equal(out.name, "示例同事");
  assert.deepEqual(calls.watch, [["feishu", "oc_peer", {
    reason: "tool", name: "示例同事", kind: "p2p", workspace: "",
  }]]);
});

test("tool: ou_ falls back to its own key when the lookup fails", async () => {
  const { app, calls } = fakeApp({
    im: { adapter: () => ({ async resolveUserChat() { throw new Error("通讯录不可用"); } }) },
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "ou_demo_peer" });
  assert.equal(out.ok, true);
  assert.equal(out.chat_id, "ou_demo_peer");
  assert.equal(calls.watch[0][1], "ou_demo_peer", "回退 key 仍交给 watchChat 建会话");
  assert.equal(calls.watch[0][2].kind, "p2p");
});

test("tool: ou_ is a person, so kind=group is a mismatch", async () => {
  const { app, calls } = fakeApp();
  const out = await watchViaTool(app, { platform: "feishu", chat: "ou_demo_peer", kind: "group" });
  assert.equal(out.reason, "kind_mismatch");
  assert.equal(out.actual_kind, "p2p");
  assert.equal(calls.watch.length, 0);
});

test("tool: a resolved oc_ that is locally blocked is not opened", async () => {
  const { app, calls } = fakeApp({
    state: {
      data: { paused: false },
      listChats: () => [{
        platform: "feishu", chat_id: "oc_peer", name: "示例同事", kind: "p2p", blocked: true,
      }],
    },
    im: {
      adapter: () => ({
        async resolveUserChat() {
          return { ok: true, found: true, chat_id: "oc_peer", name: "示例同事", verified: true };
        },
      }),
    },
  });
  assert.equal((await watchViaTool(app, { platform: "feishu", chat: "ou_demo_peer" })).reason,
    "blocked");
  assert.equal(calls.watch.length, 0);
});

test("tool: wecom / dingtalk exact IDs pass through with a p2p default", async () => {
  const wecom = fakeApp();
  const w = await watchViaTool(wecom.app, { platform: "wecom", chat: "zhangsan" });
  assert.equal(w.ok, true);
  assert.deepEqual(wecom.calls.watch[0], ["wecom", "zhangsan", {
    reason: "tool", name: "", kind: "p2p", workspace: "",
  }]);

  const ding = fakeApp();
  const d = await watchViaTool(ding.app, { platform: "dingtalk", chat: "cidrDemoGroup001==", kind: "group" });
  assert.equal(d.ok, true);
  assert.deepEqual(ding.calls.watch[0], ["dingtalk", "cidrDemoGroup001==", {
    reason: "tool", name: "", kind: "group", workspace: "",
  }]);
  assert.equal((await watchViaTool(ding.app, { platform: "dingtalk", chat: "DdDemoPeer001", kind: "group" })).reason,
    "kind_mismatch", "钉钉 openDingTalkId 只可能是私聊");
});

test("tool: a real not_found says so without telling the caller to use chat_id", async () => {
  const { app } = fakeApp();
  const out = await watchViaTool(app, { platform: "feishu", chat: "不存在的会话" });
  assert.equal(out.reason, "not_found");
  assert.match(out.hint, /没找到该会话/);
  assert.doesNotMatch(out.hint, /改用 chat_id/);
});

test("tool: a failed opening probe is surfaced in the hint", async () => {
  const { app } = fakeApp({
    watchChat: async () => ({
      ok: true, already: false, chat: { name: "示例对象 A" },
      open: { ok: true, probe_error: "身份不可用，已暂停该平台拉取" },
    }),
  });
  const out = await watchViaTool(app, { platform: "feishu", chat: "oc_demo_a" });
  assert.equal(out.ok, true);
  assert.match(out.hint, /开场前没拉到最近消息：身份不可用/);
});
