import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import vm from "node:vm";

const root = process.argv[2];
if (!root) throw Error("Pass the patched upstream directory");
const source = stripTypeScriptTypes(await readFile(resolve(root, "apps/server/src/index.ts"), "utf8"));

// 运行真实 main() 传给 HTTP 服务的 fetch，捕获启动边界；不启动数据库、定时器或监听端口。
async function boot(prefix) {
  let handler;
  const proc = { env:{}, argv:[], on(){}, once(){} };
  const cx = vm.createContext({ process:proc, Request, Response, URL, console });
  const values = {
    "node:url": { pathToFileURL(){} },
    "@hono/node-server": { serve(options){ handler=options.fetch; return {}; } },
    "@reactive-resume/env/server": { env:{ PINGX_RESUME_BASE_PATH:prefix, APP_URL:"https://pingxingxian.space", SERVER_PORT:3000 } },
    "./startup/checks": { runStartupChecks(){} },
    "./http/app": { createApp(){ return { fetch(req){return new Response("upstream:"+new URL(req.url).pathname);} }; } },
    "@reactive-resume/auth/config": { initializeAuth(){} },
    "./startup/career-scheduler": { startCareerScheduler(){} },
    "./startup/storage-cleanup": { startStorageCleanupScheduler(){} },
  };
  const mods=Object.fromEntries(Object.entries(values).map(([key,v])=>[key,new vm.SyntheticModule(Object.keys(v),function(){
    for(const [k,x] of Object.entries(v))this.setExport(k,x);
  },{context:cx})]));
  for(const mod of Object.values(mods)){await mod.link(()=>{throw Error("Unexpected dependency");});await mod.evaluate();}
  const entry=new vm.SourceTextModule(source,{context:cx,importModuleDynamically:async id=>mods[id]});
  await entry.link(id=>mods[id]); await entry.evaluate(); await entry.namespace.main();
  return (path,method="GET")=>handler(new Request("https://tools.example.test"+path,{method}));
}
const toolbox=await boot("/resume");
for(const method of ["GET","HEAD"]){
  const res=await toolbox("/resume/?locale=zh-CN",method);
  assert.equal(res.status,302);
  assert.equal(res.headers.get("location"),"/resume/dashboard/documents/import?locale=zh-CN");
  assert.equal(res.headers.get("cache-control"),"no-store");
}
const canonical=await toolbox("/resume?locale=zh-CN");
assert.equal(canonical.status,308);
assert.equal(new URL(canonical.headers.get("location")).pathname,"/resume/");
for(const [path,target] of [["/resume/dashboard/documents/import","/dashboard/documents/import"],["/resume/api/auth/callback/custom","/api/auth/callback/custom"],["/resume/assets/editor.js","/assets/editor.js"],["/api/health","/api/health"]]){
  assert.equal(await (await toolbox(path)).text(),"upstream:"+target);
}
assert.equal(await (await toolbox("/resume/","POST")).text(),"upstream:/");
assert.equal((await toolbox("/other")).status,404);
const native=await boot("");
assert.equal(await (await native("/")).text(),"upstream:/");
// 登录页既可能收到路由相对地址，也可能收到已经带子路径的地址；回跳只加一次前缀。
const clientBase = new vm.SourceTextModule(stripTypeScriptTypes(await readFile(resolve(root,"apps/web/src/libs/resume-base.ts"),"utf8")), {
  initializeImportMeta(meta){ meta.env={ BASE_URL:"/resume/" }; }
});
await clientBase.link(()=>{ throw Error("Unexpected dependency"); }); await clientBase.evaluate();
for (const href of ["/dashboard/documents/import","/resume/dashboard/documents/import"])
  assert.equal(clientBase.namespace.resumePath(href),"/resume/dashboard/documents/import");
console.log("PASS: actual HTTP adapter redirects before prerender on GET/HEAD; native root, callback, assets and private prefix unchanged.");
