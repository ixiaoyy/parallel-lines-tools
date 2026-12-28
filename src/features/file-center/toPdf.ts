/** 本机文件中心支持的输入。使用扩展名分流，再由 Worker 核对文件实际内容。 */
const formats = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['txt', ''], ['docx', '']
]);
export const pdfInputs: readonly string[] = [...formats.keys()];
export const pdfBatchBytes = 100 * 1024 * 1024;
export type PdfSource = { file: File; imageType: string };

/** 一次生成一份 PDF；任一来源失败即整批终止，不跳过原件，也不在主线程解压或绘制。 */
export async function toPdf(files: File[], signal: AbortSignal): Promise<File> {
  if (signal.aborted) throw new DOMException('pdf_cancelled', 'AbortError');
  if (!files.length || files.length > 20 || files.reduce((sum, file) => sum + file.size, 0) > pdfBatchBytes)
    throw new Error('pdf_batch');
  const sources = files.map(file => {
    const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
    const imageType = ext ? formats.get(ext) : undefined;
    if (imageType === undefined || !file.size || file.size > 20 * 1024 * 1024) throw new Error('pdf_source');
    return { file, imageType };
  });

  return new Promise<File>((resolve, reject) => {
    const worker = new Worker(new URL('./toPdf.worker.ts', import.meta.url), { type: 'module' });
    const cancel = () => finish();
    const timer = setTimeout(cancel, 120_000);
    // 主线程直接终止解码和写出，超时或取消后不接受迟到的下载件。
    function finish(file?: File) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      if (signal.aborted) reject(new DOMException('pdf_cancelled', 'AbortError'));
      else if (file instanceof File && file.type === 'application/pdf' && file.size) resolve(file);
      else reject(new Error('pdf_failed'));
    }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<File | undefined>) => finish(data);
    worker.onmessageerror = cancel;
    worker.onerror = event => { event.preventDefault(); cancel(); };
    try { worker.postMessage(sources); }
    catch { cancel(); }
  });
}
