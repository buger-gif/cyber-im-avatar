import assert from "node:assert/strict";
import test from "node:test";

import { requestAuthorized } from "../lib/panel-auth.js";

const TOKEN = "a".repeat(48);
const PEER = { principal: { kind: "owner" } };

function req(headers = {}) {
  return { headers };
}

test("token 命中时放行，来源是 token", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN }), TOKEN), "token");
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN }), TOKEN, PEER), "token", "token 优先");
});

test("handler 收到 peer 时放行：token 过期或无 token 也照放", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN.slice(1) }), TOKEN, PEER), "dsh");
  assert.equal(requestAuthorized(req(), TOKEN, PEER), "dsh");
});

test("peer 为空（undefined / null）时不放行，不把空 peer 当放行", () => {
  assert.equal(requestAuthorized(req(), TOKEN, undefined), null);
  assert.equal(requestAuthorized(req(), TOKEN, null), null);
});

test("token 必须完全相等，不做前后缀匹配", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": `${TOKEN}0` }), TOKEN), null);
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN.slice(0, -1) }), TOKEN), null);
});
