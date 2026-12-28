import type { Request, Response, Source } from '../../pages/tools/pdf/pdfTask.worker';
import { selection } from '../../pages/tools/pdf/split-pdf/selection';

type PdfAction = { op: 'merge' } | { op: 'extract'; pages: string };

/** 对本轮 PDF 副本按序合并或严格选页。整批共用一个独立线程，只有全部来源通过才能交付。 */
export async function processPdf(
  files: File[], action: PdfAction, signal: AbortSignal
): Promise<{ file: File; pages: number }> {
  const cancelled = () => new DOMException('pdf_cancelled', 'AbortError');
  if (signal.aborted) throw cancelled();
  if (action.op !== 'merge' && action.op !== 'extract') throw new Error('invalid_file');
  if (action.op === 'extract' ? files.length !== 1 : files.length < 2 || files.length > 20)
    throw new Error('file_count');

  // 空串只在原工具的手动表单代表全部页，不能把对话中未给出的范围当作整份交付。
  const range = action.op === 'extract' ? action.pages : null;
  if (action.op === 'extract' && (typeof range !== 'string' || !range.trim())) throw new Error('syntax');
  const sources: Source[] = Array.from(files, (file, id) => {
    // 与原 PDF 选择器一致，扩展名或 MIME 可用于分流；能否实际使用仍以原件解析结果为准。
    if (!(file instanceof File) || !file.size || (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)))
      throw new Error('invalid_file');
    return { id, file };
  });

  let worker: Worker;
  try {
    worker = new Worker(new URL('../../pages/tools/pdf/pdfTask.worker.ts', import.meta.url), { type: 'module' });
  } catch { throw new Error('worker_failed'); }

  return new Promise((resolve, reject) => {
    let next = 0;
    let pages = 0;
    let finished = false;
    const abort = () => finish(cancelled());
    const timer = setTimeout(() => finish(new Error('timeout')), 120_000);

    // 读、写共用总时限；包括取消和异常在内，只释放一次，拒收迟到回执。
    function finish(result: File | Error | DOMException) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (result instanceof File) resolve({ file: result, pages });
      else reject(result);
    }

    function send(request: Request) {
      try { worker.postMessage(request); }
      catch { finish(new Error('worker_failed')); }
    }

    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = event => { event.preventDefault(); finish(new Error('worker_failed')); };
    worker.onmessageerror = () => finish(new Error('worker_failed'));
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if (finished) return;
      if (data.type === 'saved' && next === sources.length && data.file instanceof File &&
          data.file.type === 'application/pdf' && data.file.size) return finish(data.file);
      if (data.type !== 'read' || next >= sources.length || data.info.length !== 1 || data.info[0].id !== next)
        return finish(new Error('worker_failed'));

      // 来源编号绑定本轮顺序，重名不覆盖。读取失败即终止，不发送剩余原件或导出请求。
      const info = data.info[0];
      if ('issue' in info) return finish(new Error(info.issue === 'invalid' ? 'invalid_file' : info.issue));
      if (!Number.isSafeInteger(info.pages) || info.pages < 1) return finish(new Error('invalid_file'));
      pages += info.pages;
      next++;
      if (next < sources.length) return send({ type: 'read', source: sources[next] });
      if (range === null) return send({ type: 'merge', sources });

      // 用这份实际文件的页数复核完整范围，包括上一步合并后的页码；与 Worker 采用同一套去重规则。
      const chosen = selection(range, pages);
      if (typeof chosen === 'string') return finish(new Error(chosen));
      pages = chosen.count;
      send({ type: 'extract', sources, range });
    };
    send({ type: 'read', source: sources[0] });
  });
}
