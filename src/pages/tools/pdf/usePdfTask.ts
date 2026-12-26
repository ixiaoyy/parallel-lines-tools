import { useEffect, useRef, useState } from 'react';
import type { Info, Request, Response, Source } from './pdfTask.worker';

type Stage = 'reading' | 'writing';
type Notice = 'failed' | 'cancelled' | 'timeout';

/** 两个 PDF 页面各自持有一份工作会话，隔离文件、核对状态和仅对本次输入有效的下载。 */
export function usePdfTask() {
  const [sources, setSources] = useState<Source[]>([]);
  const [info, setInfo] = useState<Info[]>([]);
  const [stage, setStage] = useState<Stage>();
  const [notice, setNotice] = useState<Notice>();
  const [result, setResult] = useState<File>();
  const serial = useRef(0);
  const worker = useRef<Worker>();
  const pending = useRef<Stage>();
  const timer = useRef<number>();

  /** 卸载、换批或中止时释放文档与工作线程，不允许迟到消息恢复旧结果。 */
  function stop() {
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = undefined;
    pending.current = undefined;
  }
  useEffect(() => stop, []);

  /** 保留文件供修改或重试；任何失败都不提供旧文件下载。 */
  function cancel(reason: Notice) {
    stop();
    setStage(undefined);
    setResult(undefined);
    setNotice(reason);
  }

  /** 同步锁住重复点击，整次读取或导出最多等待两分钟，不自动重试。 */
  function run(request: Request) {
    if (pending.current || !request.sources.length) return;
    pending.current = request.type === 'read' ? 'reading' : 'writing';
    setStage(pending.current);
    setResult(undefined);
    setNotice(undefined);
    try {
      const active = worker.current ?? new Worker(new URL('./pdfTask.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      active.onmessage = ({ data }: MessageEvent<Response>) => {
        if (worker.current !== active) return;
        window.clearTimeout(timer.current);
        pending.current = undefined;
        setStage(undefined);
        if (data.type === 'read') setInfo(data.info);
        else if (data.type === 'saved') setResult(data.file);
        else cancel('failed');
      };
      active.onerror = active.onmessageerror = () => {
        if (worker.current === active) cancel('failed');
      };
      timer.current = window.setTimeout(() => cancel('timeout'), 120000);
      active.postMessage(request);
    } catch {
      // 浏览器可能在创建 Worker 或复制文件消息时同步拒绝，恢复成可重试状态。
      cancel('failed');
    }
  }

  /** 页码编辑不打断页数读取，也不会触发导出。 */
  function invalidate() {
    if (pending.current === 'writing') {
      stop();
      setStage(undefined);
    }
    setResult(undefined);
    if (info.length) setNotice(undefined);
  }

  /** 选择、追加或移除时重新核对清单。只调序时复用原页数，不读文件。 */
  function change(next: Source[]) {
    invalidate();
    setSources(next);
    if (next.length === sources.length && next.every(item => sources.includes(item))) return;
    if (pending.current || !next.length) {
      stop();
      setStage(undefined);
    }
    setInfo([]);
    setNotice(undefined);
    if (next.length) run({ type: 'read', sources: next });
  }

  /** 每次选择生成独立编号，允许合并同名或重复选择的文件。 */
  function select(files: File[], append = false) {
    const added = files.map(file => ({ id: ++serial.current, file }));
    change(append ? [...sources, ...added] : added);
  }

  const byId = new Map(info.map(item => [item.id, item]));
  const ready = sources.length > 0 && sources.every(item => {
    const metadata = byId.get(item.id);
    return metadata && 'pages' in metadata;
  });
  const total = info.reduce((sum, item) => sum + ('pages' in item ? item.pages : 0), 0);

  return {
    sources, byId, total, ready, stage, notice, result, invalidate, change, select,
    cancel: () => cancel('cancelled'),
    retry: () => run({ type: 'read', sources }),
    extract: (range: string) => run({ type: 'extract', sources, range }),
    merge: () => run({ type: 'merge', sources })
  };
}
