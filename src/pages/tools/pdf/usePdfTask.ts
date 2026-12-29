import { useEffect, useRef, useState } from 'react';
import type { Info, Request, Response, Source } from './pdfTask.worker';

type Stage = 'reading' | 'writing';
type Notice = 'failed' | 'cancelled' | 'timeout';
type List = { sources: Source[]; byId: Map<number, Info> };
type Work = Exclude<Request, { type: 'release' }>;

/** 页数和失败原因都属于选择时生成的编号。主线程一次只交给 Worker 一份待读原件。 */
export function usePdfTask() {
  const latest = useRef<List>({ sources: [], byId: new Map() });
  const [{ sources, byId }, setList] = useState(latest.current);
  const [stage, setStage] = useState<Stage>();
  const [notice, setNotice] = useState<Notice>();
  const serial = useRef(0);
  const worker = useRef<Worker>();
  const pending = useRef<Work>();
  const timer = useRef<number>();
  const complete = useRef<(result?: File) => void>();

  /** 读取回执可能先于下一次 React 渲染，始终按最新清单排下一份。 */
  function publish(list: List) {
    latest.current = list;
    setList(list);
  }

  function stop() {
    complete.current?.();
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = undefined;
    pending.current = undefined;
  }
  useEffect(() => stop, []);

  /** 取消或异常会释放整个线程，旧回执不能覆盖新选择。保留原件供手动重试。 */
  function cancel(reason: Notice) {
    stop();
    setStage(undefined);
    setNotice(reason);
  }

  /** 每个读取批次共用两分钟上限，包括途中追加的文件，不按文件重置。 */
  function run(request: Work) {
    if (pending.current) return;
    pending.current = request;
    setStage(request.type === 'read' ? 'reading' : 'writing');
    setNotice(undefined);
    try {
      const active = worker.current ?? new Worker(new URL('./pdfTask.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      active.onmessage = ({ data }: MessageEvent<Response>) => {
        if (worker.current !== active) return;
        if (data.type === 'failed') return cancel('failed');
        if (data.type === 'read') {
          const current = latest.current;
          const info = new Map(current.byId);
          for (const item of data.info) info.set(item.id, item);
          publish({ sources: current.sources, byId: info });
          // 调序、追加、移除只改变下一项，已核对过的坏文件也不自动重试。
          const next = current.sources.find(item => !info.has(item.id));
          if (next) {
            pending.current = { type: 'read', source: next };
            try {
              active.postMessage(pending.current);
            } catch {
              cancel('failed');
            }
            return;
          }
        } else {
          complete.current?.(data.file);
        }
        window.clearTimeout(timer.current);
        pending.current = undefined;
        setStage(undefined);
      };
      active.onerror = active.onmessageerror = () => {
        if (worker.current === active) cancel('failed');
      };
      timer.current = window.setTimeout(() => cancel('timeout'), 120000);
      active.postMessage(request);
    } catch {
      cancel('failed');
    }
  }

  /** 只有原件清单改变才中断写出；已经交付给对话的历史结果独立保留。 */
  function invalidate() {
    if (pending.current && pending.current.type !== 'read') {
      stop();
      setStage(undefined);
    }
    if (latest.current.byId.size === latest.current.sources.length) setNotice(undefined);
  }

  /** 保留列表里的已读项，重排不读取文件；删除在读项时才重启后续读取。 */
  function change(next: Source[]) {
    const current = latest.current;
    if (next.length === current.sources.length && next.every((s, i) => current.sources[i] === s)) return;
    invalidate();
    const ids = new Set(next.map(s => s.id));
    const removed = current.sources.filter(s => !ids.has(s.id));
    const info = new Map(current.byId);
    for (const s of removed) info.delete(s.id);
    publish({ sources: next, byId: info });

    const job = pending.current;
    // 仅当在读的文件本身被移除或清空时终止；原件仍在的情况下保持缓存和进度。
    if (!next.length || (job?.type === 'read' && !ids.has(job.source.id))) {
      stop();
      setStage(undefined);
    } else if (worker.current && removed.length) {
      try {
        worker.current.postMessage({ type: 'release', ids: removed.map(s => s.id) } satisfies Request);
      } catch {
        return cancel('failed');
      }
    }
    if (!removed.length && next.length === current.sources.length) return;
    setNotice(undefined);
    const source = next.find(s => !info.has(s.id));
    if (source && !pending.current) run({ type: 'read', source });
  }

  /** 同名或重复选择的 PDF 保持独立，追加时不覆盖尚未渲染的上一批。 */
  function select(files: File[], append = false) {
    const added = files.map(file => ({ id: ++serial.current, file }));
    change(append ? [...latest.current.sources, ...added] : added);
  }

  const ready = !!sources.length && sources.every(({ id }) => {
    const info = byId.get(id);
    return info && 'pages' in info;
  });
  let total = 0;
  for (const info of byId.values()) if ('pages' in info) total += info.pages;

  /** 对话发送时沿用已读原件和当前顺序，取消时终止同一个 Worker，不发起第二次转换。 */
  function save(signal: AbortSignal, range?: string) {
    return new Promise<File>((resolve, reject) => {
      if (!ready || pending.current || signal.aborted) return reject(new Error('invalid_file'));
      const abort = () => cancel('cancelled');
      complete.current = file => {
        complete.current = undefined;
        signal.removeEventListener('abort', abort);
        if (file?.size && file.type === 'application/pdf') resolve(file);
        else reject(new Error('pdf_failed'));
      };
      signal.addEventListener('abort', abort, { once: true });
      run(range === undefined ? { type: 'merge', sources } : { type: 'extract', sources, range });
    });
  }

  return {
    sources, byId, total, ready, stage, notice, change, select, save,
    cancel: () => cancel('cancelled'),
    retry: () => {
      const source = sources.find(s => !byId.has(s.id));
      if (source) run({ type: 'read', source });
    },
  };
}
