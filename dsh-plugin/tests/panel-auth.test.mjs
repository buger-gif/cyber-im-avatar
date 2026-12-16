import assert from "node:assert/strict";
import test from "node:test";

import { requestAuthorized } from "../lib/panel-auth.js";

const TOKEN = "a".repeat(48);
const PEER = { principal: { kind: "owner" } };

function req(headers = {}) {
  return { headers };
}

test("token 命中时放行，来源是 token", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN }), TOKEN, null), "token");
});

test("handler 收到 peer 时直接放行：token 过期、connection 缺失也照放", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN.slice(1) }), TOKEN, null, PEER), "dsh");
  assert.equal(requestAuthorized(req(), TOKEN, null, PEER), "dsh");
});

test("peer 优先于自调 admit：Cordis 下 admit 抛 without inject 也不影响放行", () => {
  const connection = {
    admit: () => { throw new Error('cannot get property "connection.authentication" without inject'); },
  };
  assert.equal(requestAuthorized(req(), TOKEN, connection, PEER), "dsh");
});

test("peer 为空（undefined / null）时退回旧路径，不把空 peer 当放行", () => {
  assert.equal(requestAuthorized(req(), TOKEN, null, undefined), null);
  assert.equal(requestAuthorized(req(), TOKEN, null, null), null);
});

test("token 命中时不再问 DSH（DSH 拒绝也照放）", () => {
  const connection = { admit: () => ({ rejection: 401 }) };
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN }), TOKEN, connection), "token");
});

test("0.3：admit 返回 peer 时放行，来源是 dsh", () => {
  const connection = { admit: () => ({ peer: PEER }) };
  assert.equal(requestAuthorized(req(), TOKEN, connection), "dsh");
});

test("0.3：admit 返回 rejection 时拒绝（401 / 403 / 503 一视同仁）", () => {
  for (const rejection of [401, 403, 503]) {
    const connection = { admit: () => ({ rejection }) };
    assert.equal(requestAuthorized(req(), TOKEN, connection), null, `rejection=${rejection}`);
  }
});

test("0.3：admit 返回空对象 / undefined / peer 为空都不算放行", () => {
  assert.equal(requestAuthorized(req(), TOKEN, { admit: () => ({}) }), null);
  assert.equal(requestAuthorized(req(), TOKEN, { admit: () => undefined }), null);
  assert.equal(requestAuthorized(req(), TOKEN, { admit: () => ({ peer: undefined }) }), null);
});

test("0.3：admit 抛错时不放行，也不把异常抛给请求线程", () => {
  const connection = { admit: () => { throw new Error("boom"); } };
  assert.equal(requestAuthorized(req(), TOKEN, connection), null);
});

test("两个入口都在时优先用 admit（0.3 宿主可能同时留着旧的）", () => {
  let asked = 0;
  const connection = {
    admit: () => ({ peer: PEER }),
    requestRejection: () => { asked += 1; return 401; },
  };
  assert.equal(requestAuthorized(req(), TOKEN, connection), "dsh");
  assert.equal(asked, 0);
});

test("0.2：requestRejection 放行（undefined）时仍按旧语义通过", () => {
  const connection = { requestRejection: () => undefined };
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN.slice(1) }), TOKEN, connection), "dsh");
});

test("0.2：requestRejection 返回 401 / 403 都拒绝", () => {
  assert.equal(requestAuthorized(req(), TOKEN, { requestRejection: () => 401 }), null);
  assert.equal(requestAuthorized(req(), TOKEN, { requestRejection: () => 403 }), null);
});

test("0.2：requestRejection 抛错时不放行", () => {
  const connection = { requestRejection: () => { throw new Error("boom"); } };
  assert.equal(requestAuthorized(req(), TOKEN, connection), null);
});

test("connection 缺失 / 两个入口都没有时只认 token", () => {
  assert.equal(requestAuthorized(req(), TOKEN, null), null);
  assert.equal(requestAuthorized(req(), TOKEN, {}), null);
});

test("token 必须完全相等，不做前后缀匹配", () => {
  assert.equal(requestAuthorized(req({ "x-im-token": `${TOKEN}0` }), TOKEN, null), null);
  assert.equal(requestAuthorized(req({ "x-im-token": TOKEN.slice(0, -1) }), TOKEN, null), null);
});
