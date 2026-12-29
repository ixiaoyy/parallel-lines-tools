/** 本机文件中心支持的输入。使用扩展名分流，再由 Worker 核对文件实际内容。 */
const formats = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['txt', ''], ['docx', '']
]);
export const pdfInputs: readonly string[] = [...formats.keys()];
export const pdfBatchBytes = 100 * 1024 * 1024;
export type Publication={blocks:import('../documents/source').Block[]}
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

  return render(sources,signal);
}

/** 只接收工作台已生成的可见段落，不接收原件、HTML、链接指令或任意排版代码。 */
export function publishPdf(input:unknown, signal:AbortSignal) {
  if (!Array.isArray(input) || !input.length || input.length>5000) throw new Error('pdf_source')
  let length=0
  const blocks=Array.from(input,(item,i):Publication['blocks'][number]=>{
    if (!item || typeof item!=='object' || Object.keys(item).length!==2 ||
        !['body','heading','section'].includes(item.style) || typeof item.text!=='string' ||
        (!i && item.style!=='heading') || !item.text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(item.text))
      throw new Error('pdf_source')
    length+=item.text.length
    if (length>500000) throw new Error('pdf_source')
    return {line:i+1,text:item.text,heading:item.style==='heading'?1:item.style==='section'?2:undefined}
  })
  return render({blocks},signal)
}

/** 直接排版和原有文件转换共用取消、时限及成品检查，工作线程不执行网络操作。 */
function render(sources:PdfSource[]|Publication,signal:AbortSignal) {
  if (signal.aborted) throw new DOMException('pdf_cancelled','AbortError')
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
