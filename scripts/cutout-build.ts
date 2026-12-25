import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import lock from './cutout-model-lock.json';

/** 旧构建不下载新模型。显式要求 AI 成品时，必须给出与上游 LFS 锁一致的本地文件。 */
export function cutoutAssets(): Plugin {
  const path = process.env.TOOLBOX_CUTOUT_MODEL || '.media-core/background-isnet/isnet-quint8.onnx';
  const found = existsSync(path);
  const bytes = found ? readFileSync(path) : null;
  if (bytes && (bytes.length !== lock.bytes || createHash('sha256').update(bytes).digest('hex') !== lock.sha256)) {
    throw new Error('IS-Net asset does not match scripts/cutout-model-lock.json');
  }
  if (!bytes && (process.env.TOOLBOX_CUTOUT_MODEL || process.env.TOOLBOX_REQUIRE_CUTOUT === '1')) {
    throw new Error('Missing IS-Net asset; run node scripts/prepare-cutout-model.mjs before building');
  }
  const filename = 'assets/isnet-' + lock.sha256.slice(0,16) + '.onnx';
  const url = '/' + filename;
  return {
    name: 'toolbox-cutout-assets',
    config: () => ({ define: { __CUTOUT_MODEL_URL__: JSON.stringify(bytes ? url : '') } }),
    configureServer(server) {
      if (!bytes) return;
      server.middlewares.use((req,res,next) => {
        if (req.url !== url || !['GET','HEAD'].includes(req.method ?? '')) return next();
        res.setHeader('Content-Type','application/octet-stream');
        res.setHeader('Content-Length',bytes.length);
        res.end(req.method === 'HEAD' ? undefined : bytes);
      });
    },
    generateBundle() {
      if (!bytes) return;
      this.emitFile({type:'asset',fileName:filename,source:bytes});
      for (const file of ['IMG-LY-AGPL.md','DIS-LICENSE.md','ThirdPartyLicenses.json','NOTICE.txt']) {
        this.emitFile({type:'asset',fileName:'assets/cutout-'+file,source:readFileSync('licenses/cutout/'+file)});
      }
    }
  };
}
