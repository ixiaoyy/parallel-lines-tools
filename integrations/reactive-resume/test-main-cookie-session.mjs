import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";

const root = process.argv[2];
const context = vm.createContext({ Headers, Response, AbortSignal, fetch });
const captured = await readFile(join(root,"packages/api/src/main-resume-session.ts"),"utf8");
const code = new vm.SourceTextModule(stripTypeScriptTypes(captured),{context});
class ORPCError extends Error { constructor(code){super(code);this.code=code;} }
const crypto = await import("node:crypto");
await code.link(name => {
	const values = name === "node:crypto" ? {createHash:crypto.createHash} :
		name === "@orpc/server" ? {ORPCError} :
		name === "drizzle-orm" ? {and(){},eq(){}} :
		name === "@reactive-resume/db/client" ? {db:{}} : {account:{},user:{}};
	return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context});
});
await code.evaluate();
const {readResumeMainState} = code.namespace;
const token = "a".repeat(42) + "." + "b".repeat(30);
const headers = new Headers({ cookie:"other=never-forward; __Host-pl-unified=" + token });
const main = "https://pingxingxian.space/api/v1/auth/unified/state";
let calls=0;
const authority = (data,status=200) => async (url,init) => {
	calls++; assert.equal(url,main);
	assert.deepEqual(Object.keys(init.headers),["cookie"]);
	assert.equal(init.headers.cookie,"__Host-pl-unified="+token);
	assert.equal(init.redirect,"error"); assert.equal(init.cache,"no-store");
	return Response.json({data},{status});
};
const live = {authenticated:true,subject:"user_1",auth_epoch:"d".repeat(64)};
assert.equal((await readResumeMainState(headers,authority(live))).subject,"user_1");
assert.equal(await readResumeMainState(headers,authority({authenticated:false,subject:null,auth_epoch:null})),null);
assert.equal(await readResumeMainState(new Headers({cookie:"pingx-resume.session_token=ignored"}),authority(live)),null);
await assert.rejects(readResumeMainState(new Headers({cookie:headers.get("cookie"),origin:"https://tools.pingxingxian.space"}),authority(live)), {code:"FORBIDDEN"});
await assert.rejects(readResumeMainState(new Headers({cookie:headers.get("cookie"),authorization:"Bearer ignored"}),authority(live)), {code:"FORBIDDEN"});
assert.equal(calls,2);
await assert.rejects(readResumeMainState(headers,authority(null,503)),{code:"SERVICE_UNAVAILABLE"});
await assert.rejects(readResumeMainState(headers,authority({...live,auth_epoch:null})),{code:"SERVICE_UNAVAILABLE"});
console.log("PASS: main cookie only, stable subject, revocation, origin fence and authority outage");
