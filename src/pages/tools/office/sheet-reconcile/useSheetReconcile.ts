import { useEffect, useRef, useState } from 'react';
import type { Filter, Meta, Page, Reply, Request } from './reconcile.worker';

type Job = Omit<Extract<Request, { kind: 'read' }>, 'id'> |
  Omit<Extract<Request, { kind: 'compare' }>, 'id'> |
  Omit<Extract<Request, { kind: 'page' }>, 'id'> |
  Omit<Extract<Request, { kind: 'export' }>, 'id'>;
type Result = Pick<Extract<Reply, { kind: 'compared' }>, 'counts' | 'unresolved'>;
export type Failure = Extract<Reply, { kind: 'invalidFile' }> | { kind: 'failed'; issue: 'timeout' | 'download' | Extract<Reply, { kind: 'failed' }>['issue'] };
const blank: Page = { total: 0, rows: [] };

/** 本地任务串行执行；更换文件或取消时释放 Worker，并拒收之前的结果。 */
export function useSheetReconcile(zh: boolean) {
  const worker = useRef<Worker>();
  const timer = useRef<number>();
  const active = useRef<number>();
  const serial = useRef(0);
  const [busy, setBusy] = useState<Job['kind']>();
  const [tables, setTables] = useState<[Meta, Meta]>();
  const [result, setResult] = useState<Result>();
  const [failure, setFailure] = useState<Failure>();
  const [downloaded, setDownloaded] = useState(false);
  const [page, setPage] = useState(blank);
  const [filter, setFilter] = useState<Filter>('all');
  const [index, setIndex] = useState(0);

  function clearResult() {
    setResult(undefined);
    setDownloaded(false);
    setFailure(undefined);
    setPage(blank);
    setFilter('all');
    setIndex(0);
  }

  function release() {
    active.current = undefined;
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = undefined;
  }

  function reset() {
    release();
    clearResult();
    setTables(undefined);
    setBusy(undefined);
  }

  useEffect(() => () => release(), []);

  function request(job: Job) {
    if (active.current != null) return;
    setFailure(undefined);
    setDownloaded(false);
    const id = ++serial.current;
    active.current = id;
    setBusy(job.kind);
    const failWorker = (issue: 'timeout' | 'unexpected') => {
      reset();
      setFailure({ kind: 'failed', issue });
    };
    try {
      const runner = worker.current ??= new Worker(new URL('./reconcile.worker.ts', import.meta.url), { type: 'module' });
      runner.onerror = () => failWorker('unexpected');
      runner.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (worker.current !== runner || active.current !== data.id) return;
        window.clearTimeout(timer.current);
        active.current = undefined;
        setBusy(undefined);
        switch (data.kind) {
          case 'loaded': setTables(data.tables); break;
          case 'compared': setResult(data); setPage(data.page); break;
          case 'page':
            if (job.kind === 'page') {
              setPage(data.page);
              setIndex(job.index);
              setFilter(job.filter);
            }
            break;
          case 'export': {
            try {
              const url = URL.createObjectURL(new Blob([data.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
              const link = document.createElement('a');
              link.href = url;
              link.download = zh ? '两表核对明细.xlsx' : 'reconciliation-report.xlsx';
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              setDownloaded(true);
            } catch {
              setFailure({ kind: 'failed', issue: 'download' });
            }
            break;
          }
          default: setFailure(data);
        }
      };
      timer.current = window.setTimeout(() => failWorker('timeout'), 90_000);
      runner.postMessage({ ...job, id } satisfies Request);
    } catch {
      failWorker('unexpected');
    }
  }

  return { busy, tables, result, failure, downloaded, page, filter, index, reset, clearResult, request };
}
