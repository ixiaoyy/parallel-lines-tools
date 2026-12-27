import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Reply, Request } from '../../pages/tools/office/sheet-reconcile/reconcile.worker';
import { checkSheets, sheetHeaders } from './checkSheets';

const files = [new File(['A'], 'same.csv'), new File(['B'], 'same.csv')];
const rules = { keys: [['订单号', '编号']], values: [['金额', '金额']], trimKeys: true, literal: false };

/** 隔离 Worker 通信，只模拟表头；实际核对及完整工作簿另由浏览器回读。 */
function intercept() {
  const sent = vi.fn();
  const terminated = vi.fn();
  vi.stubGlobal('Worker', class {
    onmessage?: (event: MessageEvent<Reply>) => void;
    terminate = terminated;
    postMessage(request: Request) {
      sent(request);
      if (request.kind !== 'read') return;
      const data: Reply = { kind: 'loaded', id: request.id, tables: [
        { filename: files[0].name, headers: ['订单号', '金额'], rows: 1 },
        { filename: files[1].name, headers: ['金额', '编号'], rows: 1 }
      ] };
      queueMicrotask(() => this.onmessage?.(new MessageEvent('message', { data })));
    }
  });
  return { sent, terminated };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('file center sheet reconciliation', () => {
  it('reads both schemas in input order; missing or overlapping columns never reach compare', async () => {
    const { sent } = intercept();
    const signal = new AbortController().signal;
    await expect(sheetHeaders(files, signal)).resolves.toEqual([['订单号', '金额'], ['金额', '编号']]);
    await expect(checkSheets(files, { ...rules, keys: [['单号', '编号']] }, signal))
      .rejects.toMatchObject({ code: 'missing_column', side: 'A', column: '单号' });
    await expect(checkSheets(files, { ...rules, values: [['金额', '编号']] }, signal))
      .rejects.toMatchObject({ code: 'duplicate_column', side: 'B', column: '编号' });
    await expect(checkSheets(files, { ...rules, tolerance: 1 }, signal)).rejects.toThrow('invalid_rules');
    expect(sent.mock.calls.every(([request]) => request.kind === 'read')).toBe(true);
  });

  it('maps names on each side independently and releases the worker on timeout', async () => {
    vi.useFakeTimers();
    const { sent, terminated } = intercept();
    const job = checkSheets(files, rules, new AbortController().signal);
    const failure = expect(job).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(90_000);
    await failure;
    expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: 'compare', rules: { keys: [[0, 1]], values: [[1, 0]], trimKeys: true, literal: false }
    }));
    expect(terminated).toHaveBeenCalledOnce();
  });

  it('stops before comparing when cancelled while reading', async () => {
    const { sent, terminated } = intercept();
    const controller = new AbortController();
    const job = checkSheets(files, rules, controller.signal);
    controller.abort();
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(sent).toHaveBeenCalledOnce();
    expect(terminated).toHaveBeenCalledOnce();
  });
});
