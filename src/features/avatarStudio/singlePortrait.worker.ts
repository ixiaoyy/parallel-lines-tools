import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasmUrl from '@avatar-ort-wasm?url';
import wasmModuleUrl from '@avatar-ort-module?url';
import modelUrl from './vendor/face-detection-yunet-2026may.onnx?url';

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
export type LocatedPortrait = { face: Box; left: Point; right: Point; nose: Point; mouth: Point };
export type LocateResult = { landmarks: LocatedPortrait } | { error: 'face' | 'eyes' | 'runtime' };
type Detection = { face: Box; points: Point[]; score: number };

const INPUT = 640;
env.wasm.numThreads = 1;
env.wasm.wasmPaths = {
  // 工作树的 node_modules 可能是 Windows 目录联接。开发服务从站点根访问它，
  // 避免 Vite 的外部文件 URL 回退成 HTML；构建仍使用指纹化的本站资源。
  mjs: new URL(import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs' : wasmModuleUrl, self.location.origin).href,
  wasm: new URL(import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm' : wasmUrl, self.location.origin).href
};

function overlap(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return w * h / (a.w * a.h + b.w * b.h - w * h);
}

const confidence = (strength: number) => Math.min(1, Math.max(0, strength));

/** 按 YuNet 官方解码方式将各层网格还原为脸框及眼、鼻、嘴角；模型和 WASM 都从本站加载。 */
async function locate(image: ImageBitmap): Promise<LocateResult> {
  const tmp = new OffscreenCanvas(INPUT, INPUT);
  const ctx = tmp.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('No image canvas');
  const scale = INPUT / Math.max(image.width, image.height);
  const dx = (INPUT - image.width * scale) / 2;
  const dy = (INPUT - image.height * scale) / 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, INPUT, INPUT);
  ctx.drawImage(image, dx, dy, image.width * scale, image.height * scale);
  const rgba = ctx.getImageData(0, 0, INPUT, INPUT).data;
  const size = INPUT * INPUT;
  const input = new Float32Array(size * 3);
  // YuNet 使用不做归一化的 BGR 通道平面，透明区域仅在识别时补白。
  for (let i = 0; i < size; i++) {
    input[i] = rgba[4 * i + 2];
    input[i + size] = rgba[4 * i + 1];
    input[i + 2 * size] = rgba[4 * i];
  }
  const response = await fetch(modelUrl, {redirect: 'error'});
  if (!response.ok) throw new Error('Missing YuNet weight');
  const session = await InferenceSession.create(await response.arrayBuffer(), {executionProviders: ['wasm']});
  const detections: Detection[] = [];
  try {
    const outputs = await session.run({ [session.inputNames[0]]: new Tensor('float32', input, [1, 3, INPUT, INPUT]) });
    const output = (name: string, count: number) => {
      const value = outputs[name];
      if (!value || value.type !== 'float32' || value.data.length !== count) throw new Error('Unexpected YuNet output');
      return value.data as Float32Array;
    };
    for (const step of [8, 16, 32]) {
      const across = INPUT / step;
      const count = across * across;
      const cls = output('cls_' + step, count);
      const obj = output('obj_' + step, count);
      const bbox = output('bbox_' + step, count * 4);
      const kps = output('kps_' + step, count * 10);
      for (let i = 0; i < count; i++) {
        const score = Math.sqrt(confidence(cls[i]) * confidence(obj[i]));
        if (!(score >= .74)) continue;
        const col = i % across;
        const row = Math.floor(i / across);
        const cx = ((col + bbox[i * 4]) * step - dx) / scale;
        const cy = ((row + bbox[i * 4 + 1]) * step - dy) / scale;
        const w = Math.exp(bbox[i * 4 + 2]) * step / scale;
        const h = Math.exp(bbox[i * 4 + 3]) * step / scale;
        if (![cx,cy,w,h].every(Number.isFinite) || w < 55 || h < 60 || cx <= 0 || cy <= 0 || cx >= image.width || cy >= image.height) continue;
        const face = {x:cx-w/2, y:cy-h/2, w, h};
        const points = Array.from({length: 5}, (_, k) => ({
          x: ((col + kps[i * 10 + 2 * k]) * step - dx) / scale,
          y: ((row + kps[i * 10 + 2 * k + 1]) * step - dy) / scale
        }));
        detections.push({face, points, score});
      }
    }
  } finally { await session.release(); }
  const unique: Detection[] = [];
  for (const candidate of detections.sort((a, b) => b.score - a.score).slice(0, 80)) {
    if (!unique.some(match => overlap(match.face,candidate.face) >= .36)) unique.push(candidate);
  }
  if (unique.length !== 1) return {error: 'face'};
  const {face, points:[right,left,nose,mouthRight,mouthLeft]} = unique[0];
  const gap = left.x - right.x;
  const eyeY = (left.y + right.y) / 2;
  const mouth = {x: (mouthRight.x + mouthLeft.x) / 2, y: (mouthRight.y + mouthLeft.y) / 2};
  // 排除明显侧脸、歪头或越界关键点，避免把动作画到头发和背景上。
  if (gap < face.w * .28 || gap > face.w * .69 || Math.abs(left.y - right.y) > gap * .20 ||
      nose.x < right.x + gap * .17 || nose.x > left.x - gap * .17 ||
      mouth.y <= eyeY + gap * .37 || mouth.y >= eyeY + gap * 1.34 ||
      [right,left,mouth].some(p=>p.x<=0||p.y<=0||p.x>=image.width||p.y>=image.height)) return {error:'eyes'};
  return {landmarks: {face,left,right,nose,mouth}};
}

self.addEventListener('message', async (event: MessageEvent<ImageBitmap>) => {
  const image = event.data;
  try { self.postMessage(await locate(image) satisfies LocateResult); }
  catch (error) {
    console.warn('avatar_portrait_detection_failed', error);
    self.postMessage({error: 'runtime'} satisfies LocateResult);
  } finally { image.close(); }
}, {once: true});
