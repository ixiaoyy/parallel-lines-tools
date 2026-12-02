import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const file=process.argv[2];
if(!file)throw Error("Usage: node test-word-photo-loader.mjs <patched-use-resume-export.ts>");
const s=await readFile(file,'utf8');
const i=s.indexOf('async function loadWordPhoto('), j=s.indexOf('/** Builds one export file.',i);
assert.ok(i>=0&&j>i);
let requests=[], closed=0, status=200, format='image/png';
const ctx=vm.createContext({
 URL,AbortSignal,Blob,Uint8Array,
 window:{location:{href:'https://tools.example.invalid/resume/builder/a',origin:'https://tools.example.invalid'}},
 t:(x)=>x[0],
 fetch:async(url,options)=>{
   requests.push({url,options});
   return {ok:status===200,blob:async()=>new Blob(['fixture'],{type:format})};
 },
 createImageBitmap:async()=>({width:192,height:96,close(){closed++;}}),
});
const load=vm.runInContext(stripTypeScriptTypes(s.slice(i,j))+'\nloadWordPhoto',ctx);
assert.equal(await load({hidden:true,url:'https://outside.invalid/private.png'}),undefined);
await assert.rejects(load({hidden:false,url:'https://outside.invalid/owner/uploads/account/pictures/image.png'}),/Upload the photo/);
await assert.rejects(load({hidden:false,url:'/api/private-documents/fixture'}),/Upload the photo/);
assert.equal(requests.length,0);
const url='/resume/api/uploads/account/pictures/example.png';
const result=await load({hidden:false,url});assert.equal(result.type,'png');
assert.equal(result.width,96);assert.equal(result.height,48);assert.equal(closed,1);
assert.equal(requests[0].options.credentials,'same-origin');
assert.equal(requests[0].options.redirect,'error');
assert.equal(requests[0].options.cache,'no-store');
status=404;
await assert.rejects(load({hidden:false,url}),/Couldn't read your private photo/);
status=200;format='image/svg+xml';
await assert.rejects(load({hidden:false,url}),/Use a PNG or JPEG/);
console.log('PASS Word browser photo loader: ownership route, requests, size and denied cases');

