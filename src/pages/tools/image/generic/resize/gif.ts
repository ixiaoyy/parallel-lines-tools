import { runFFmpegTask } from 'lib/ffmpeg';
import { checkSize, target } from './dimensions';
import { bounds, ResizeError, type Dimensions, type Options } from './types';

/** 先读 GIF 容器的逻辑画布及实际帧数；既限制源解码，又限制目标帧总像素。 */
export function gifInfo(data: Uint8Array) {
  const ascii = (offset: number,n: number) => String.fromCharCode(...data.subarray(offset,offset+n));
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  if (data.length < 14 || !/^GIF8[79]a$/.test(ascii(0,6))) throw new ResizeError('invalid');
  const before: Dimensions = [view.getUint16(6,true),view.getUint16(8,true)];
  checkSize(before);
  const colors = (flag: number) => (flag & 128) ? 3 * (2 << (flag & 7)) : 0;
  let i = 13 + colors(data[10]);
  let frames = 0;
  let loop = -1;
  function subBlocks() {
    while (i < data.length) {
      const length = data[i++];
      if (!length) return;
      i += length;
    }
    throw new ResizeError('invalid');
  }
  while (i < data.length) {
    const type = data[i++];
    if (type === 0x3b && frames) return { before, frames, loop };
    if (type === 0x21) {
      const label = data[i++];
      if (label === 0xff && data[i] === 11 && ['NETSCAPE2.0','ANIMEXTS1.0'].includes(ascii(i+1,11)) &&
          data[i+12] === 3 && data[i+13] === 1 && i+15 < data.length) loop = view.getUint16(i+14,true);
      subBlocks();
    } else if (type === 0x2c && i+10 < data.length) {
      const x = view.getUint16(i,true), y = view.getUint16(i+2,true);
      const w = view.getUint16(i+4,true), h = view.getUint16(i+6,true);
      if (!w || !h || x+w>before[0] || y+h>before[1]) throw new ResizeError('invalid');
      i += 10 + colors(data[i+8]); // 9 字节描述与色表，再跳过最小码长。
      frames++;
      if (frames * before[0] * before[1] > bounds.gifPixels) throw new ResizeError('pixels');
      subBlocks();
    } else throw new ResizeError('invalid');
  }
  throw new ResizeError('invalid');
}

/** 复用工具箱锁定的本机媒体 Worker，保留 GIF 帧和循环次数，不回退为静帧。 */
export async function animated(file: File, options: Options, signal: AbortSignal) {
  const data = new Uint8Array(await file.arrayBuffer());
  const { before, frames, loop } = gifInfo(data);
  const after = target(before,options);
  if (frames * after[0] * after[1] > bounds.gifPixels) throw new ResizeError('pixels');
  if (before[0] === after[0] && before[1] === after[1]) return { blob: file,before,after };
  return runFFmpegTask(async ({ffmpeg,tempFile}) => {
    const input = tempFile('.gif'), output = tempFile('.gif');
    await ffmpeg.writeFile(input,data);
    const code = await ffmpeg.exec(['-ignore_loop','1','-i',input,'-vf',
      'scale='+after.join(':')+':flags=lanczos,split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse',
      '-loop',String(loop),output]);
    if (code !== 0) throw new ResizeError('failed');
    const bytes = new Uint8Array(await ffmpeg.readFile(output) as Uint8Array);
    const actual = gifInfo(bytes);
    if (actual.frames !== frames || actual.before.some((n,i)=>n!==after[i])) throw new ResizeError('format');
    return {blob:new Blob([bytes],{type:'image/gif'}),before,after};
  },{signal});
}
