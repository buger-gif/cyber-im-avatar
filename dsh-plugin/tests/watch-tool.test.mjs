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