import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// workspaces.js 在导入时定 DSH_HOME；每个测试文件独立进程，先设临时目录再动态导入。
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "workspaces-lib-"));
process.env.DSH_HOME = path.join(TMP, "dsh");
fs.mkdirSync(path.join(process.env.DSH_HOME, "storages"), { recursive: true });

const ws = await import("../lib/workspaces.js");
const STORAGE = path.join(process.env.DSH_HOME, "storages", "workspace.json");

function mkdir(name) {
  const p = path.join(TMP, name);
  fs.mkdirSync(p, { recursive: true });
  return fs.realpathSync(p);
}

function writeStorage(data) {
  fs.writeFileSync(STORAGE, JSON.stringify(data), "utf8");
}

test("0.4 workspace.json resolves defaultEnvironmentId main directory from environments table", () => {
  const mainA = mkdir("v3-a-main");
  const extraA = mkdir("v3-a-extra");
  const b = mkdir("v3-b");
  writeStorage({
    tables: {
      workspaces: {
        w1: { title: "环境甲", defaultEnvironmentId: "env-a", sessionIds: ["s1", "s2"] },
        w2: { title: "环境乙", defaultEnvironmentId: "env-b", sessionIds: [] },
      },
      environments: {
        "env-a": { resources: [{ kind: "dir", path: mainA }, { kind: "dir", path: extraA }] },
        "env-b": { resources: [{ kind: "dir", path: b }] },
      },
    },
    global: { defaultWorkspaceId: "w2" },
  });

  assert.equal(ws.environmentMainDir({ "env-a": { resources: [{ kind: "dir", path: mainA }] } }, "env-a"), mainA);
  assert.equal(ws.environmentMainDir({}, "env-missing"), "");

  const list = ws.listWorkspaces();
  assert.equal(list.length, 2);
  const rowA = list.find((w) => w.id === "w1");
  assert.equal(rowA.path, mainA, "多目录环境取第一个主目录，不是 extra");
  assert.equal(rowA.sessions, 2);
  assert.equal(ws.defaultPath(), b, "默认工作区 w2 的主目录");
  assert.equal(ws.describe(mainA).in_dsh, true);
  assert.equal(ws.describe(mainA).title, "环境甲");
  const eff = ws.resolveForChat({ workspace: "" });
  assert.equal(eff.path, b);
  assert.equal(eff.source, "default");
  const explicit = ws.resolveForChat({ workspace: mainA });
  assert.equal(explicit.path, mainA);
  assert.equal(explicit.id, "w1");
  assert.equal(explicit.in_dsh, true);
});

test("rows with unresolvable directory are skipped and default falls back to existing workspace", () => {
  const ok = mkdir("v3-ok");
  writeStorage({
    tables: {
      workspaces: {
        bad1: { title: "缺环境", defaultEnvironmentId: "env-none" },
        bad2: { title: "空资源", defaultEnvironmentId: "env-empty" },
        gone: { title: "目录已删", defaultEnvironmentId: "env-gone" },
        good: { title: "仍在", defaultEnvironmentId: "env-ok" },
      },
      environments: {
        "env-empty": { resources: [] },
        "env-gone": { resources: [{ kind: "dir", path: path.join(TMP, "deleted-dir") }] },
        "env-ok": { resources: [{ kind: "dir", path: ok }] },
      },
    },
    global: { defaultWorkspaceId: "gone" },
  });
  const list = ws.listWorkspaces();
  assert.deepEqual(list.map((w) => w.id).sort(), ["gone", "good"]);
  assert.equal(list.find((w) => w.id === "gone").exists, false);
  assert.equal(ws.defaultPath(), ok, "显式默认目录不存在时退回第一个存在的已登记工作区");
});
