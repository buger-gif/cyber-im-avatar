import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("engines.dsh covers the whole 0.4.x line and keeps runtime dependency-free", () => {
  // 宿主以 semver.satisfies(v, range, { includePrerelease: true }) 匹配：
  // 覆盖 0.4.0-rc.1 起的整个 0.4.x（小版本升级不必重发包），挡住 0.3.x / 0.4.0-alpha.* 与 0.5.0+。
  assert.equal(pkg.engines?.dsh, ">=0.4.0-rc.1 <0.5.0-0");
  assert.equal(pkg.engines?.node, ">=22.5");
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
});
