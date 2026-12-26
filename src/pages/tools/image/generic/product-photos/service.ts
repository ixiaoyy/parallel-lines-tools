import { ImageCompressionError, validateImageDimensions } from '../compress/service';
import { entryName, limits, placement, sourceTypes, validLayout, validPrefix, type Layout, type Size } from './layout';

export type Issue = 'type' | 'bytes' | 'pixels' | 'animation' | 'invalid' | 'encode' | 'outputLimit';
export type ProductEntry = {
  input: File; output: File; source: Size; target: Size; content: Size; small: boolean;
} | { input: File; issue: Issue };

class ProductFailure extends Error {
  constructor(readonly issue: Issue) { super(issue); }
}

/** 检查文件头后只解码一张，再释放位图和画布。白底仅填透明和空白画布，不换原图背景。 */
async function compose(input: File, layout: Layout, signal: AbortSignal) {
  if (!sourceTypes.includes(input.type)) throw new ProductFailure('type');
  if (!input.size || input.size > limits.fileBytes) throw new ProductFailure('bytes');
  await validateImageDimensions(input);
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    signal.throwIfAborted();
    const source: Size = [bitmap.width, bitmap.height];
    const target: Size = [Number(layout.width), Number(layout.height)];
    const { x, y, width, height, small } = placement(source, layout);
    canvas.width = target[0];
    canvas.height = target[1];
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ProductFailure('encode');
    if (layout.format !== 'png') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, x, y, width, height);
    const mime = 'image/' + layout.format;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.92));
    signal.throwIfAborted();
    if (!blob || blob.type !== mime || !blob.size) throw new ProductFailure('encode');
    return { blob, source, target, content: [width, height] as Size, small };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

/** 逐项报告失败，编号按原始排序保留空号，避免主图失败后详情图悄悄顶替。 */
export async function organize(files: File[], layout: Layout, prefix: string, signal: AbortSignal, progress: (done: number) => void) {
  if (!files.length || files.length > limits.count || files.reduce((sum, file) => sum + file.size, 0) > limits.totalBytes ||
      !validLayout(layout) || !validPrefix(prefix)) throw new Error('batch');
  const results: ProductEntry[] = [];
  let size = 0;
  for (const input of files) {
    signal.throwIfAborted();
    try {
      const { blob, ...info } = await compose(input, layout, signal);
      if (size + blob.size > limits.resultBytes) throw new ProductFailure('outputLimit');
      const output = new File([blob], entryName(prefix, results.length, layout.format), { type: blob.type });
      size += output.size;
      results.push({ input, output, ...info });
    } catch (cause) {
      signal.throwIfAborted();
      const issue: Issue = cause instanceof ProductFailure ? cause.issue
        : cause instanceof ImageCompressionError && (cause.code === 'animation' || cause.code === 'pixels') ? cause.code : 'invalid';
      results.push({ input, issue });
    }
    progress(results.length);
  }
  return results;
}

/** 只打包本批已经编码成功的图片，不包含原图、失败文件或路径。 */
export async function productZip(entries: ProductEntry[], signal: AbortSignal) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const entry of entries) {
    signal.throwIfAborted();
    if ('output' in entry) zip.file(entry.output.name, await entry.output.arrayBuffer(), { compression: 'STORE' });
  }
  signal.throwIfAborted();
  return zip.generateAsync({ type: 'blob' }, () => signal.throwIfAborted());
}
