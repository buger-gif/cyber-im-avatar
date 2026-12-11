/**
 * 把仓库根目录的 skill 打包进插件 npm 包（prepack 时跑）。
 * 只带 SKILL.md 与 references/；不带仓库脚本、gate/verify_docs/tests。
 * 产物 dsh-plugin/skill/ 不进 git（见 .gitignore）。
 */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const OUT = resolve(HERE, "..", "skill");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, "SKILL.md"), join(OUT, "SKILL.md"));
cpSync(join(ROOT, "references"), join(OUT, "references"), {
  recursive: true,
  filter: (p) => !/__pycache__|\.pyc$|\.DS_Store$/.test(p),
});
console.log("bundled skill ->", OUT);
