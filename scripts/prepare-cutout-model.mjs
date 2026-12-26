import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import lock from './cutout-model-lock.json' with { type: 'json' };
const target = fileURLToPath(new URL('../.media-core/background-isnet/isnet-quint8.onnx',import.meta.url));

/** 只在明确准备时下载固定上游原件。现有缓存错误则停止，不覆盖，也不尝试其他镜像。 */
async function prepare() {
  const verify = async path => {
    const data = await readFile(path);
    if (data.length !== lock.bytes || createHash('sha256').update(data).digest('hex') !== lock.sha256) throw new Error('IS-Net weight does not match the pinned LFS object');
  };
  try {
    await verify(target);
    console.log('IS-Net verified:',target);
    return;
  } catch(error) { if (error?.code !== 'ENOENT') throw error; }
  await mkdir(dirname(target),{recursive:true});
  const temp = await mkdtemp(resolve(dirname(target),'prepare-'));
  try {
    const path = resolve(temp,basename(target));
    const curl = spawnSync('curl',['-fsS','--proto','=https','--connect-timeout','15','--max-time','180','--max-filesize',String(lock.bytes),'-o',path,lock.source],{stdio:'inherit',timeout:185000});
    if (curl.error || curl.status !== 0) throw new Error('Unable to download the pinned IS-Net object');
    await verify(path);
    await rename(path,target);
    console.log('IS-Net verified:',target);
  } finally {
    await rm(resolve(temp,basename(target)),{force:true});
    // 只移除此调用创建的空临时目录，不清除缓存树。
    const { rmdir } = await import('node:fs/promises');
    await rmdir(temp);
  }
}
await prepare();
