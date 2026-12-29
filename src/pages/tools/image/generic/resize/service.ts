import JSZip from 'jszip';
import { ImageCompressionError, validateImageDimensions } from '../compress/service';
import { checkSize, target, valid } from './dimensions';
import { bounds, formats, ResizeError, type Dimensions, type Entry, type Options } from './types';

type Encoding = { type?: 'image/jpeg' | 'image/png' | 'image/webp'; quality?:number };

/** 统一按已解码方向绘制静态图。调用取消后不保留迟到的位图或结果。 */
async function raster(file: File, options: Options, signal: AbortSignal, encoding?:Encoding) {
  await validateImageDimensions(file);
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(file,{imageOrientation:'from-image'});
  const canvas = document.createElement('canvas');
  try {
    signal.throwIfAborted();
    const before: Dimensions = [bitmap.width,bitmap.height];
    const after = target(before,options);
    const type=encoding?.type ?? file.type;
    if (type===file.type && encoding?.quality===undefined && before.every((n,i)=>n===after[i])) return { blob:file,before,after };
    canvas.width = after[0];
    canvas.height = after[1];
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ResizeError('failed');
    // JPEG 无法表示透明度。对话端确认后再统一使用白底，与按体积压缩路径一致。
    if (type==='image/jpeg' && file.type!=='image/jpeg') {
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,...after);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,0,0,...after);
    const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve,type,(encoding?.quality ?? 92)/100));
    signal.throwIfAborted();
    if (!blob || blob.type !== type) throw new ResizeError('format');
    return { blob,before,after };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

function nameFor(filename: string, mime: string, used: Set<string>, resized:boolean) {
  const extension = mime === 'image/svg+xml' ? 'svg' : mime === 'image/jpeg' ? 'jpg' : mime.slice(6);
  const stem = (filename.replace(/\.[^.]*$/,'').replace(/[\\/:*?"<>|\p{Cc}]/gu,'_').slice(0,120) || 'image') + (resized ? '-resized' : '');
  let name = stem + '.' + extension;
  for (let n=2; used.has(name.toLowerCase()); n++) name=stem+'-'+n+'.'+extension;
  used.add(name.toLowerCase());
  return name;
}

/** 批量只保留已明确交付的成品与逐文件错误。取消时不把处理中间结果发布到页面。 */
export async function resizeImages(files: File[], options: Options, signal: AbortSignal, progress: (done: number)=>void, encoding?:Encoding) {
  if (files.length > bounds.files) throw new ResizeError('count');
  if (files.reduce((sum,f)=>sum+f.size,0) > bounds.batchBytes) throw new ResizeError('batchBytes');
  if (encoding && (files.some(file=>!/^image\/(?:jpeg|png|webp)$/.test(file.type)) ||
    encoding.quality!==undefined && (!Number.isInteger(encoding.quality)||encoding.quality<10||encoding.quality>100))) {
    throw new ResizeError('invalid');
  }
  if (!valid(options)) throw new ResizeError('invalid');
  const used = new Set<string>();
  const entries: Entry[] = [];
  let bytes = 0;
  for (const input of files) {
    signal.throwIfAborted();
    try {
      if (!formats.includes(input.type)) throw new ResizeError('type');
      if (!input.size || input.size > bounds.fileBytes) throw new ResizeError('size');
      const {blob,before,after} = input.type === 'image/svg+xml' ?
        await (await import('./vectors')).vector(input,options) :
        input.type === 'image/gif' ? await (await import('./gif')).animated(input,options,signal) :
        await raster(input,options,signal,encoding);
      signal.throwIfAborted();
      checkSize(after);
      if (bytes + blob.size > bounds.resultBytes) throw new ResizeError('outputLimit');
      bytes += blob.size;
      const output = new File([blob],nameFor(input.name,blob.type,used,!encoding || before.some((n,i)=>n!==after[i])),{type:blob.type});
      entries.push({input,output,before,after});
    } catch (error) {
      signal.throwIfAborted();
      const issue = error instanceof ResizeError ? error.issue :
        error instanceof ImageCompressionError ?
          error.code === 'animation' || error.code === 'pixels' ? error.code : 'invalid' : 'failed';
      entries.push({input,issue});
    }
    progress(entries.length);
  }
  return entries;
}

/** ZIP 只接受本次实际成功的成品，命名已在处理时去重，不重新编码。 */
export async function archive(entries: Entry[], signal: AbortSignal) {
  const zip = new JSZip();
  for (const item of entries) {
    signal.throwIfAborted();
    if ('output' in item) zip.file(item.output.name,await item.output.arrayBuffer());
  }
  signal.throwIfAborted();
  return zip.generateAsync({type:'blob'},() => signal.throwIfAborted());
}
