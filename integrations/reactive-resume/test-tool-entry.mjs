// node --experimental-vm-modules test-tool-entry.mjs <已应用补丁的上游目录>
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";

const root = process.argv[2];
if (!root) throw new Error("Pass the patched upstream directory");
const read = file => readFile(join(root, "apps/web/src", file), "utf8");
const [entry, paths] = await Promise.all([read("routes/_home/index.tsx"), read("libs/resume-base.ts")]);

// 直接执行本版路由的 beforeLoad 和实际 OAuth 路径函数；路由跳转对象由轻量替身捕获，不冒充浏览器回调。
async function load(base) {
	const context = vm.createContext({});
	const module = (src) => new vm.SourceTextModule(stripTypeScriptTypes(src), {
		context, initializeImportMeta(meta) { meta.env = { BASE_URL: base }; },
	});
	const mock = values => new vm.SyntheticModule(Object.keys(values), function() {
		for (const [key, value] of Object.entries(values)) this.setExport(key, value);
	}, { context });
	const mocks = {
		"@tanstack/react-router": mock({ createFileRoute: () => options => options, redirect: options => options }),
		"@/features/homepage/page": mock({ Homepage() {} }),
		"@/libs/seo": mock({ getHomepageMeta() {} }),
	};
	const route = module(entry), baseModule = module(paths);
	await route.link(specifier => mocks[specifier]);
	await baseModule.link(() => { throw new Error("Unexpected dependency"); });
	await Promise.all([route.evaluate(), baseModule.evaluate()]);
	return { beforeLoad: route.namespace.Route.beforeLoad, resumePath: baseModule.namespace.resumePath };
}
const native = await load("/");
assert.equal(native.beforeLoad(), undefined);
const toolbox = await load("/resume/");
assert.throws(() => toolbox.beforeLoad(), redirect => {
	assert.equal(redirect.to, "/dashboard/documents/import");
	assert.equal(redirect.replace, true);
	// dashboard 原样传 location.href：两种表示均只能产生一个 /resume 前缀。
	for (const href of [redirect.to, "/resume" + redirect.to]) {
		assert.equal(toolbox.resumePath(href), "/resume/dashboard/documents/import");
	}
	return true;
});
console.log("PASS: toolbox entry sends a base-free router target; custom OAuth preserves one prefix; native homepage stays unchanged");
