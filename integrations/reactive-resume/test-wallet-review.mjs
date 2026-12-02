import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
const moduleWith = (exports, context) => new vm.SyntheticModule(Object.keys(exports), function () {
  for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
}, { context });
class ORPCError extends Error { constructor(code){ super(code); this.code=code; } }
let upstream, calls=0;
const context=vm.createContext({ Buffer, AbortSignal, Headers, TextDecoder, fetch:async (url,opts)=>{
  calls++;
  assert.equal(url,"https://pingxingxian.space/api/v1/workspace/ai/resume-review");
  assert.equal(opts.headers.cookie,"verified-fixture");
  assert.equal(opts.redirect,"error");
  assert.deepEqual(Object.keys(JSON.parse(opts.body)),["prompt","auth_epoch"]);
  return upstream;
}});
const file=resolve(process.argv[2],"packages/api/src/features/ai/wallet-review.ts");
const mod=new vm.SourceTextModule(stripTypeScriptTypes(await readFile(file,"utf8")),{context});
await mod.link(id=>moduleWith(id==="@orpc/client"?{ORPCError}:{
  mainOrigin:"https://pingxingxian.space",resumeMainCookie:()=> "verified-fixture",
},context));
await mod.evaluate();
const run=(text="履历正文")=>mod.namespace.walletReview(new Headers(),"a".repeat(64),text);
const r=(s)=>new Response(s,{headers:{"content-type":"text/event-stream"}});
upstream=r('event: delta\ndata: {"text":"中文"}\n\nevent: done\ndata: {}\n\n');
assert.equal(await run(),"中文");
upstream=r('event: error\ndata: {"code":"workspace_ai_insufficient_quota"}\n\n');
await assert.rejects(run(),{code:"PAYMENT_REQUIRED"});
upstream=r('event: delta\ndata: {"text":"incomplete"}\n\n');
await assert.rejects(run(),{code:"BAD_GATEWAY"});
await assert.rejects(run("简".repeat(3000)),{code:"PAYLOAD_TOO_LARGE"});
assert.equal(calls,3);
console.log("PASS: wallet success, quota, incomplete stream and zero requests for oversized input");
