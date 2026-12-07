// node test-reviewed-copy.mjs <上游源码根>；执行真实导入、回执、复制和浏览器 hook，以内存记录替代 PostgreSQL。
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
const root=process.argv[2];if (!root) throw Error('Pass the patched upstream directory');
const read=f=>readFile(join(root,f),'utf8');
const [crud,ownership,documents,hook]=await Promise.all(['packages/api/src/features/resume/crud.ts','packages/api/src/features/documents/ownership.ts','packages/api/src/features/documents/service.ts','apps/web/src/features/documents/import/use-resume-import.ts'].map(read));
const noImports=s=>s.replace(/^import[\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'');
const body=(s,from,to)=>{let i=s.indexOf(from),j=s.indexOf(to,i+from.length);assert.ok(i>=0&&j>i,from);return s.slice(i,j);};
const run=(s,c)=>vm.runInContext(stripTypeScriptTypes(s),c);
const env={PINGX_RESUME_BASE_PATH:'/resume'};
const tables=Object.fromEntries(['resume','application','createRequest','careerArtifact'].map(k=>[k,new Map()]));
const schema=Object.fromEntries(Object.keys(tables).map(k=>[k,{kind:k,id:'id'}]));
const db={select:()=>({from:t=>({where:id=>tables[t.kind].has(id)?[tables[t.kind].get(id)]:[]})}),
 insert:t=>({values:row=>({onConflictDoNothing:()=>({returning:()=>{if(tables[t.kind].has(row.id))return [];tables[t.kind].set(row.id,row);return [row];}})})})};
class Failure extends Error{constructor(code){super(code);this.code=code;}}
const back=vm.createContext({env,db,schema,eq:(_field,id)=>id,createHash,ORPCError:Failure,generateId:randomUUID,generateRandomName:()=>'Fixture',findFreeResumeName:(_user,name)=>name});
run(noImports(body(ownership,'const canonical =','/** Revalidate a document')),back);
let copyFail=false;
back.resumeService={
 async getById({id,userId}){let row=tables.resume.get(id);if(!row||row.userId!==userId) throw new Failure('NOT_FOUND');return row;},
 async create(i){if(copyFail && !i.isLocked){copyFail=false;throw new Failure('COPY_FAILED');}
 if(tables.resume.has(i.id))throw new Failure('CONFLICT');
 await i.inTransaction?.(db,i.id);tables.resume.set(i.id,{...i,data:structuredClone(i.data),isLocked:i.isLocked===true});return i.id;}
};
const sub=body(crud,'\n\timport: protectedProcedure','\n\tupdate: protectedProcedure');
const handler=run('('+sub.slice(sub.indexOf('.handler(')+9,sub.lastIndexOf('}),')+1)+')',back);
const copy=run('('+body(documents,'copyForJob: async','\n};').slice('copyForJob: '.length).trim().replace(/,$/,'')+')',back);
const data={basics:{name:'合成',headline:'测试'},metadata:{page:{locale:'zh-CN'}},sections:{},summary:{content:'原文'}};
const call=(owner,input)=>handler({context:{user:{id:owner}},input});
let letterOpened,letters=0,step,reads=0,imports=0,copyCalls=0,lostOriginal=false,lostCopy=false,importUsesAi;
function browser(base,owner) {
 const isToolboxResume=base==='/resume/';
 const ui=vm.createContext({AbortController,generateId:randomUUID,base,isToolboxResume,toast:{add(){}},openLetter:id=>{letterOpened=id;},
   useRef:current=>({current}),useState:initial=>{step=initial();return [step,v=>{step=typeof v==='function'?v(step):v;}];},useEffect:()=>{},useLingui:()=>({i18n:{locale:'zh-CN'}}),
   useQueryClient:()=>({invalidateQueries:async()=>{}}),useNewDocumentsStore:f=>f({markNew(){}}),useHasUsableAiProvider:enabled=>{assert.equal(enabled,!isToolboxResume);return {hasUsableProvider:!isToolboxResume,isUnavailable:false};},
   getAccountId:()=>owner,getAccountGeneration:()=>1,detectImportKind:f=>f.kind,readResumeFile:async(_file,_kind,options)=>{reads++;importUsesAi=options.aiAvailable;return structuredClone(data);},readImportSource:async()=>null,reviewImport:()=>({notImported:[]}),
   t:p=>p.join(''),plural:()=>'',localeSchema:{parse:v=>v},summarizeImport:()=>({sections:1,entries:1,flagged:0}),getOrpcErrorMessage:e=>e.message,
   orpc:{documents:{key:()=>[]}},client:{coverLetters:{import:async({document},o)=>{assert.equal(o.context.accountId,owner);assert.equal(document.kind,'letter');letters++;return {id:'letter-1'};}},resume:{import:async (input,o)=>{assert.equal(o.context.accountId,owner);imports++;const id=await call(owner,input);if(lostOriginal){lostOriginal=false;throw Error('Response lost');}return id;}},
    documents:{copyForJob:async(input,o)=>{assert.equal(o.context.accountId,owner);copyCalls++;const id=await copy({...input,userId:owner});if(lostCopy){lostCopy=false;throw Error('Response lost');}return id;}}}});
 return run(noImports(hook).replaceAll('import.meta.env.BASE_URL','base')+'\nuseResumeImport({openLetter})',ui);
}
const ui=browser('/resume/','A');await ui.importFile({name:'cv.docx',kind:'docx'});
const review=step;assert.equal(review.name,'review');const {original,working}=review.copies;assert.notEqual(original,working);
lostOriginal=true;await Promise.all([ui.confirm(review,false),ui.confirm(review,false)]);
assert.equal(step.name,'failed');assert.equal(imports,1);assert.equal(copyCalls,0);assert.equal(tables.resume.size,1);assert.equal(tables.resume.get(original).isLocked,true);
const retry=async()=>{step.retrySave();await new Promise(resolve=>setImmediate(resolve));};
copyFail=true;await retry();assert.equal(step.name,'failed');assert.match(step.message,/原稿已保存/);assert.equal(tables.resume.size,1);
lostCopy=true;await retry();assert.equal(step.name,'failed');assert.equal(tables.resume.size,2);
await retry();assert.equal(step.name,'imported');assert.equal(step.resumeId,working);assert.equal(step.workingCopy,true);assert.equal(tables.resume.size,2);
assert.equal(reads,1);assert.equal(tables.resume.get(working).isLocked,false);assert.equal(tables.resume.get(working).userId,'A');assert.equal(tables.resume.get(original).userId,'A');
tables.resume.get(working).data.summary.content='润色后';assert.equal(tables.resume.get(original).data.summary.content,'原文');
await assert.rejects(call('B',{data,aiOperationIds:[],toolboxOriginalId:original}),{code:'CONFLICT'});
await assert.rejects(copy({userId:'B',resumeId:original,newId:randomUUID()}),{code:'NOT_FOUND'});
await assert.rejects(call('A',{data:{...data,summary:{content:'不同请求'}},aiOperationIds:[],toolboxOriginalId:original}),{code:'CONFLICT'});
const plain=browser('/','A');env.PINGX_RESUME_BASE_PATH='';await plain.importFile({name:'cv.docx',kind:'docx'});assert.equal(step.copies,undefined);
await plain.confirm(step,false);assert.equal(step.name,'imported');assert.equal(step.workingCopy,undefined);assert.equal(tables.resume.size,3);assert.equal(tables.resume.get(step.resumeId).isLocked,false);
env.PINGX_RESUME_BASE_PATH='/resume';const other=browser('/resume/','B');
await other.importFile({name:'letter.json',kind:'cover-letter-json',text:async()=>JSON.stringify({kind:'letter'})});
assert.equal(letters,1);assert.equal(letterOpened,'letter-1');assert.equal(tables.resume.size,3);
await other.importFile({name:'resume.json',kind:'reactive-resume-json'});assert.equal(step.name,'imported');assert.equal(step.workingCopy,undefined);assert.equal(tables.resume.get(step.resumeId).userId,'B');assert.equal(tables.resume.size,4);
await other.importFile({name:'cv.pdf',kind:'pdf'},'ai');
assert.equal(step.name,'review');assert.equal(importUsesAi,false);assert.equal(tables.resume.size,4);
await plain.importFile({name:'cv.pdf',kind:'pdf'});
assert.equal(step.name,'choice');
await plain.importFile({name:'cv.pdf',kind:'pdf'},'ai');
assert.equal(importUsesAi,true);
console.log('PASS: native cover-letter and structured JSON imports unchanged');
console.log('PASS: toolbox PDF stays local; standalone PDF still offers the configured provider');
console.log('PASS: reviewed import, separate locked original and editable working copy, per-user ownership, double click, response loss at both saves, recoverable copy failure, original unchanged, native single-document import');
