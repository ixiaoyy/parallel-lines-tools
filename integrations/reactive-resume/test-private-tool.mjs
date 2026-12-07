import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import * as crypto from 'node:crypto';
import * as path from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Usage: node --experimental-vm-modules test-private-tool.mjs <patched-upstream>');
const sessions = new Map([
  ['owner', { method: 'session', user: { id: 'account-a' }, permissions: ['read'] }],
  ['other', { method: 'session', user: { id: 'account-b' }, permissions: ['read'] }],
  ['readonly-denied', { method: 'session', user: { id: 'account-a' }, permissions: ['write'] }],
  ['bearer', { method: 'bearer', user: { id: 'account-a' }, permissions: ['read'] }],
]);
const reads = [];
const injection = new Map([
  ['node:crypto', crypto], ['node:path', path],
  ['@reactive-resume/api/context', {
    resolveAuthenticationFromRequestHeaders: async (headers) => sessions.get(headers.get('x-qa-session')) ?? null,
  }],
  ['@reactive-resume/api/features/storage', {
    inferContentType: () => 'image/png',
    getStorageService: () => ({ read: async (key) => {
      reads.push(key); return { data: new Uint8Array([1, 2, 3]), size: 3, contentType: 'image/png' };
    } }),
  }],
]);
async function load(pathname) {
  const text = await readFile(resolve(root, pathname), 'utf8');
  const module = new SourceTextModule(stripTypeScriptTypes(text), { identifier: pathname });
  await module.link((specifier) => {
    const stubs = injection.get(specifier);
    if (!stubs) throw new Error('Unexpected dependency: ' + specifier);
    return new SyntheticModule(Object.keys(stubs), function () {
      for (const [key, value] of Object.entries(stubs)) this.setExport(key, value);
    });
  });
  await module.evaluate();
  return module.namespace;
}

const { handleUpload } = await load('apps/server/src/static/uploads.ts');
const url = 'https://resume.invalid/uploads/account-a/pictures/fixture.png';
for (const session of [undefined, 'other', 'readonly-denied', 'bearer']) {
  const result = await handleUpload(new Request(url, { headers: session ? { 'x-qa-session': session } : {} }));
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
}
assert.deepEqual(reads, [], 'Denied requests must not read storage');
const own = await handleUpload(new Request(url, { headers: { 'x-qa-session': 'owner' } }));
assert.equal(own.status, 200);
assert.equal(own.headers.get('Cache-Control'), 'private, no-store');
assert.equal(own.headers.get('Content-Type'), 'image/png');
assert.deepEqual(new Uint8Array(await own.arrayBuffer()), new Uint8Array([1, 2, 3]));
assert.deepEqual(reads, ['uploads/account-a/pictures/fixture.png']);

const { handleResumePdfDownload } = await load('apps/server/src/http/resume-pdf.ts');
for (const query of ['', '?token=fixture']) {
  const result = await handleResumePdfDownload(new Request('https://resume.invalid/api/resumes/a/pdf' + query), 'a');
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store');
}
console.log('PASS: private photo handler and disabled transferable PDF links (stubbed auth/storage)');
