import assert from "node:assert/strict";
import test from "node:test";

import { admitPanelRequest } from "../lib/panel-auth.js";

const TOKEN = "a".repeat(48);
const PEER = { principal: { kind: "owner" } };

function req({ headers = {}, remoteAddress = "127.0.0.1", host = "127.0.0.1:3080",
  origin } = {}) {
  const h = { host, ...headers };
  if (origin !== undefined) h.origin = origin;
  return { headers: h, socket: { remoteAddress } };
}

test("DSH 已裁决的 peer 放行：远端地址、外部 Host 都不再拦", () => {
  const out = admitPanelRequest(req({
    remoteAddress: "203.0.113.9",
    host: "app.example",
    headers: { origin: "https://app.example" },
  }), TOKEN, PEER);
  assert.deepEqual(out, { ok: true, via: "dsh" });
});

test("peer 与页面注入 token 同时在时以 peer 为准", () => {
  const out = admitPanelRequest(req({
    remoteAddress: "203.0.113.9",
    host: "app.example",
    headers: { "x-im-token": TOKEN, origin: "https://app.example" },
  }), TOKEN, PEER);
  assert.equal(out.via, "dsh");
});

test("peer 非空即放行，不把空 peer 当放行", () => {
  for (const peer of [undefined, null]) {
    const out = admitPanelRequest(req({ headers: { "x-im-token": TOKEN } }), TOKEN, peer);
    assert.equal(out.via, "token");
  }
});

test("token 兜底：本机回环 + 回环 Host + 同源 Origin 才放行", () => {
  assert.deepEqual(
    admitPanelRequest(req({ headers: { "x-im-token": TOKEN } }), TOKEN),
    { ok: true, via: "token" },
  );
  assert.deepEqual(
    admitPanelRequest(req({
      host: "localhost:3080",
      headers: { "x-im-token": TOKEN },
      origin: "http://localhost:3080",
    }), TOKEN),
    { ok: true, via: "token" },
  );
  assert.deepEqual(
    admitPanelRequest(req({
      remoteAddress: "::1",
      host: "[::1]:3080",
      headers: { "x-im-token": TOKEN },
      origin: "http://[::1]:3080",
    }), TOKEN),
    { ok: true, via: "token" },
  );
});

test("token 兜底：远端连接即使 token 正确也拒绝", () => {
  const out = admitPanelRequest(req({
    remoteAddress: "203.0.113.9",
    headers: { "x-im-token": TOKEN },
  }), TOKEN);
  assert.deepEqual(out, { ok: false, status: 403, error: "loopback only" });
});

test("token 兜底：外部 Host / 跨站 Origin 拒绝", () => {
  assert.deepEqual(
    admitPanelRequest(req({
      host: "app.example",
      headers: { "x-im-token": TOKEN },
    }), TOKEN),
    { ok: false, status: 403, error: "cross-origin denied" },
  );
  assert.deepEqual(
    admitPanelRequest(req({
      headers: { "x-im-token": TOKEN },
      origin: "http://evil.example",
    }), TOKEN),
    { ok: false, status: 403, error: "cross-origin denied" },
  );
});

test("token 不过则 401，且必须完全相等", () => {
  for (const bad of [TOKEN.slice(0, -1), `${TOKEN}0`, "", "x"]) {
    const out = admitPanelRequest(req({ headers: { "x-im-token": bad } }), TOKEN);
    assert.equal(out.ok, false);
    assert.equal(out.status, 401);
  }
  const out = admitPanelRequest(req(), TOKEN);
  assert.equal(out.status, 401);
});
