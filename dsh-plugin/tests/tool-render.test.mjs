/**
 * DSH 的 ToolOutputDefinition.render 必须返回 ContentBlock[]；返回字符串会在
 * 工具结果落库时报 `content.some is not a function`（2026-12-11 真机踩到）。
 * 这里对插件注册的三个工具统一做契约回归。
 */
import assert from "node:assert/strict";
import test from "node:test";

import { WATCH_TOOL } from "../lib/index.js";
import { SESSION_LIST_TOOL, SESSION_SEND_TOOL } from "../lib/session-link.js";

function assertRendered(blocks) {
  assert.ok(Array.isArray(blocks), "render 必须返回数组");
  assert.ok(blocks.length >= 1, "render 至少返回一个块");
  for (const b of blocks) {
    assert.equal(b.type, "text", "当前只用文本块");
    assert.equal(typeof b.text, "string", "文本块必须有 text");
    assert.ok(b.text.length > 0, "文本块不能为空");
  }
  return blocks.map((b) => b.text).join("\n");
}

test("im_watch 的 render 返回 ContentBlock[]", () => {
  const okText = assertRendered(WATCH_TOOL.output.render({}, {
    ok: true, platform: "feishu", chat_id: "oc_demo", name: "示例群", kind: "group", already: true,
  }));
  assert.match(okText, /已开值班：示例群（群，oc_demo）/);
  assert.match(okText, /之前已在值守/);
  const failText = assertRendered(WATCH_TOOL.output.render({}, { ok: false, reason: "ambiguous", candidates: ["oc_a 群"] }));
  assert.match(failText, /没有开：找到多个候选/);
  assert.match(failText, /oc_a 群/);
});

test("session_list 的 render 返回 ContentBlock[]", () => {
  const okText = assertRendered(SESSION_LIST_TOOL.output.render({}, {
    ok: true,
    sessions: [
      { sessionId: "session-a", running: true, updatedAt: Date.UTC(2026, 11, 11, 1, 0) },
      { sessionId: "session-b", running: false, cwd: "/tmp/demo", updatedAt: Date.UTC(2026, 11, 11, 2, 0) },
    ],
  }));
  assert.match(okText, /session-a {2}运行中/);
  assert.match(okText, /session-b {2}空闲 {2}\/tmp\/demo/);
  assert.equal(assertRendered(SESSION_LIST_TOOL.output.render({}, { ok: true, sessions: [] })), "没有匹配的会话。");
  assert.match(assertRendered(SESSION_LIST_TOOL.output.render({}, { ok: false, reason: "unavailable" })), /没查到：unavailable/);
});

test("session_send 的 render 返回 ContentBlock[]", () => {
  const wakeText = assertRendered(SESSION_SEND_TOOL.output.render({}, {
    ok: true, messageId: "msg-1", delivery: "wake", target: { sessionId: "session-b", status: "idle" },
  }));
  assert.match(wakeText, /已投递到 session-b（已起新轮次）/);
  const steerText = assertRendered(SESSION_SEND_TOOL.output.render({}, {
    ok: true, messageId: "msg-2", delivery: "steer", target: { sessionId: "session-c", status: "running" },
  }));
  assert.match(steerText, /已投递到 session-c（下一步前插入）/);
  assert.match(assertRendered(SESSION_SEND_TOOL.output.render({}, { ok: false, reason: "not_found" })), /没发：not_found/);
});