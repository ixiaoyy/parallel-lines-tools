import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

// 该检查在最终镜像 /app 中执行，不连模型、数据库或身份桥。
assert.equal(process.env.PINGX_RESUME_BASE_PATH, "/resume");
assert.equal(process.env.APP_REVISION, process.argv[2]);
const root = "apps/web/dist";
const nonempty = name => assert.ok(statSync(name).isFile() && statSync(name).size > 0, name);
nonempty("apps/server/dist/index.mjs");
nonempty(root + "/capture-helper.zip");
nonempty(root + "/icon/light.svg");
nonempty(root + "/icon/dark.svg");
assert.ok(readdirSync("migrations", { recursive: true }).some(p => p.endsWith(".sql")), "migration SQL missing");
assert.ok(readdirSync("apps/web/dist-prerender", { recursive: true }).some(p => p.endsWith(".html")), "prerendered pages missing");

// HTML 中真正引用的每个编译资源都必须在子路径下，且镜像中有对应实体文件。
const html = readFileSync(root + "/index.html", "utf8");
const assets = [...html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)]
  .map(m => new URL(m[1], "https://tools.invalid/resume/"))
  .filter(u => u.origin === "https://tools.invalid" && /\/assets\//.test(u.pathname));
assert.ok(assets.some(u => /\.m?js$/.test(u.pathname)), "missing application JS");
assert.ok(assets.some(u => /\.css$/.test(u.pathname)), "missing styles");
for (const { pathname } of assets) {
  assert.ok(pathname.startsWith("/resume/assets/"), "wrong application asset prefix: " + pathname);
  nonempty(path.join(root, decodeURIComponent(pathname.slice("/resume/".length))));
}
console.log("Packaged server, migrations, web, prerender and %d asset references verified.", assets.length);
