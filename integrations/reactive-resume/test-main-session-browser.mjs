// node --experimental-vm-modules test-main-session-browser.mjs <已应用补丁的 v6.1.2 源码目录>
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";

const root = process.argv[2];
if (!root) throw new Error("Missing patched upstream directory");
const source = file => readFile(path.join(root, "apps/web/src", file + ".ts"), "utf8");
async function tab(base) {
	const local = {}, session = {};
	for (const storage of [local, session]) Object.defineProperties(storage, {
		removeItem: {value(key) { delete this[key]; }}, setItem: {value(key, value) { this[key] = value; }},
	});
	const window = new EventTarget(), document = new EventTarget();
	const visits = [], removedCaches = [];
	Object.assign(window, { localStorage: local, sessionStorage: session, location: { replace: url => visits.push(url) } });
	document.visibilityState = "visible";
	const context = vm.createContext({ window, document, localStorage: local, caches: { delete: async key => removedCaches.push(key) } });
	const modules = new Map();
	const actual = async (name,file) => {
		const mod = new vm.SourceTextModule(stripTypeScriptTypes(await source(file)), {
			context, identifier: file, initializeImportMeta(meta) { meta.env = { BASE_URL: base }; },
		});
		modules.set(name,mod); return mod;
	};
	const mock = (name, entries) => modules.set(name, new vm.SyntheticModule(Object.keys(entries), function() {
		for (const [k,v] of Object.entries(entries)) this.setExport(k,v);
	}, { context }));
	let query = async () => ({ data:null, error:null }), checks=0, cancelled=0, purges=0;
	const account = await actual("./account-scope", "libs/auth/account-scope");
	modules.set("@/libs/auth/account-scope",account);
	await actual("@/libs/resume-base","libs/resume-base");
	const recover = await actual("./session-recovery","libs/auth/session-recovery");
	await actual("@/features/documents/thumbnail-store","features/documents/thumbnail-store");
	const clear = await actual("./clear-account-data","libs/auth/clear-account-data");
	mock("./client",{ authClient: { getSession: args => { assert.equal(args.query.disableCookieCache,true); checks++; return query(); } } });
	mock("zustand",{ create:init => { let state=init(); return {getState:()=>state,setState:v=>{state={...state,...v};}}; } });
	mock("@/features/resume/builder/draft",{clearResumeDrafts:()=>cancelled++});
	mock("@/features/letters/store",{useLetterEditorStore:{getState:()=>({reset(){}})}});
	mock("@/features/documents/new-documents",{useNewDocumentsStore:{setState(){}}});
	await clear.link(name=>{ assert.ok(modules.has(name),name); return modules.get(name); });
	await clear.evaluate();
	const a=account.namespace, r=recover.namespace, c=clear.namespace;
	const client={ clear(){purges++;} };
	a.registerAccountReset(()=>c.clearAccountState(client));
	c.syncAccountDataAcrossTabs(client);
	return {a,r,window,document,local,session,visits,removedCaches,setQuery:q=>{query=q;},stats:()=>[checks,cancelled,purges]};
}
const main=await tab("/resume/");
main.a.setAccountScope("A","old");
main.setQuery(async()=>({data:null,error:{status:503}}));
await main.r.reportSessionLoss("A");
main.setQuery(async()=>{throw new TypeError("network");});
await main.r.reportSessionLoss("A");
main.setQuery(async()=>({data:{user:{id:"A"},session:{id:"old"}},error:null}));
await main.r.reportSessionLoss("A");
assert.deepEqual(main.stats(),[3,0,0]);assert.deepEqual(main.visits,[]);
let answer; main.setQuery(()=>new Promise(resolve=>{answer=resolve;}));
const oldCheck=main.r.reportSessionLoss("A");
main.a.setAccountScope("A","new"); // 新登录已经生效，旧结果不得清当前会话。
answer({data:null,error:{status:401}});await oldCheck;
assert.equal(main.a.getToolboxSession(),"new"); assert.deepEqual(main.visits,[]);
main.local["reactive-resume:unsaved:new:mine"]="old-tab";
main.local["reactive-resume:unsaved:other:theirs"]="keep";
main.session["career-draft:A:example"]="old-tab";
main.setQuery(async()=>({data:null,error:{status:401}}));
main.document.dispatchEvent(new Event("visibilitychange"));
main.window.dispatchEvent(new Event("focus"));
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(main.stats(),[5,2,2]);assert.deepEqual(main.visits,["/resume/auth/login"]);
assert.equal(main.local["reactive-resume:unsaved:new:mine"],undefined);
assert.equal(main.local["reactive-resume:unsaved:other:theirs"],"keep");
assert.equal(main.session["career-draft:A:example"],undefined);
assert.deepEqual(main.removedCaches,["pingx-resume-thumbnails:old","pingx-resume-thumbnails:new"]);
main.a.setAccountScope("B","active-B");
main.setQuery(async()=>({data:{user:{id:"B"},session:{id:"active-B"}},error:null}));
const notice=new Event("storage");Object.assign(notice,{key:"reactive-resume:account-change"});
main.window.dispatchEvent(notice);await new Promise(resolve=>setImmediate(resolve));
assert.equal(main.a.getToolboxSession(),"active-B");assert.deepEqual(main.stats(),[6,2,2]);
main.setQuery(async()=>({data:{user:{id:"C"},session:{id:"active-C"}},error:null}));
await main.r.reportSessionLoss("B");
assert.equal(main.visits.at(-1),"/resume/dashboard");
const native=await tab("/");
native.a.setAccountScope("A","any");
await native.r.reportSessionLoss("A");
assert.equal(native.r.useSessionRecovery.getState().accountId,"A");
assert.deepEqual(native.visits,[]);assert.deepEqual(native.stats(),[1,0,0]);
console.log("PASS: toolbox confirmed logout, account switch, tab return, transient failures, stale replies, scoped cleanup and root recovery");
