import { useEffect, useRef, useState } from 'react';
import type { Filter, Page, Reply, Request } from './reconcile.worker';
import type { SheetInspection } from '../../../../features/file-center/checkSheets';

type Result = Extract<Reply, { kind: 'compared' }>;
type Failure = Extract<Reply, { kind: 'invalidFile' }> |
  { kind: 'failed'; issue: 'timeout' | Extract<Reply, { kind: 'failed' }>['issue'] };

/** 仅打开明细期间读取对应版本的原件。翻页沿用相同核对结果，不重跑计划、调用模型或再生成下载件。 */
export function useSheetReconcile(source: SheetInspection) {
  const [busy, setBusy] = useState(true);
  const [result, setResult] = useState<Result>();
  const [failure, setFailure] = useState<Failure>();
  const [view, setView] = useState<{ filter: Filter; index: number; page: Page }>();
  const navigate = useRef<(filter: Filter, index: number) => void>();

  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./reconcile.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      setFailure({ kind: 'failed', issue: 'unexpected' });
      return;
    }
    let serial = 0;
    let active: Request | undefined;
    let timer: number | undefined;
    function release() {
      window.clearTimeout(timer);
      active = undefined;
      navigate.current = undefined;
      worker.terminate();
    }
    function fail(error: Failure) {
      release();
      setBusy(false);
      setFailure(error);
    }
    function request(job: Request) {
      if (active) return;
      active = job;
      setBusy(true);
      timer = window.setTimeout(() => fail({ kind: 'failed', issue: 'timeout' }), 90000);
      try { worker.postMessage(job); }
      catch { fail({ kind: 'failed', issue: 'unexpected' }); }
    }
    worker.onerror = worker.onmessageerror = () => {
      if (active) fail({ kind: 'failed', issue: 'unexpected' });
    };
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (!active || active.id !== data.id) return;
      window.clearTimeout(timer);
      const job = active;
      active = undefined;
      if (data.kind === 'failed' || data.kind === 'invalidFile') return fail(data);
      if (data.kind === 'loaded' && job.kind === 'read')
        return request({ kind: 'compare', id: ++serial, rules: source.rules });
      if (data.kind === 'compared' && job.kind === 'compare') {
        setResult(data);
        setView({ filter: 'all', index: 0, page: data.page });
      } else if (data.kind === 'page' && job.kind === 'page') {
        setView({ filter: job.filter, index: job.index, page: data.page });
      } else return fail({ kind: 'failed', issue: 'unexpected' });
      setBusy(false);
    };
    navigate.current = (filter, index) => request({ kind: 'page', id: ++serial, filter, index });
    request({ id: ++serial, kind: 'read', files: source.files });
    return release;
  }, [source]);
  return { result, view, busy, failure, request: (filter: Filter, index: number) => navigate.current?.(filter, index) };
}
