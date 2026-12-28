import { afterEach, describe, expect, it, vi } from 'vitest';
import { read, utils, write } from 'xlsx';
import { readSourceTable } from '../../pages/tools/office/excel-merge/service';
import { reconcile, type Rules } from '../../pages/tools/office/sheet-reconcile/reconcile';
import { exportReport } from '../../pages/tools/office/sheet-reconcile/report';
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
    for (const tolerance of [1, undefined, '', '-0.01', '0.001', '1e-2', '0.01元', '10000000000000']) {
      await expect(checkSheets(files, { ...rules, tolerance }, signal)).rejects.toThrow('invalid_rules');
    }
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

describe('absolute amount tolerance', () => {
  const source = (rows: string) => readSourceTable(new File([rows], 'amounts.csv'));
  const numeric: Rules = { keys: [[0, 0]], values: [[1, 1]], trimKeys: false, literal: false };

  it('compares every column in cents, including the exact boundary and opposite signs, and reports original lines', async () => {
    const a = await source('id,price,tax\n001,0.29,-1.00\n002,0.30,-0.01\n003,-9999999999999.99,0');
    const b = await source('id,tax,price\n002,0.01,0.30\n001,-1.01,0.30\n003,0,9999999999999.99');
    const mapped: Rules = { ...numeric, values: [[1, 2], [2, 1]], tolerance: '0.01' };
    const result = reconcile([a, b], mapped);
    expect(result.counts).toEqual({ same: 1, changed: 2, onlyA: 0, onlyB: 0, review: 0 });
    const book = read(exportReport([a, b], mapped, result, true));
    const rows = (name: string) => utils.sheet_to_json(book.Sheets[name], { header: 1 }) as unknown[][];
    expect(rows('核对概览').find(row => row[0] === '核对字段')?.[1]).toContain('绝对差超过 0.01');
    expect(rows('逐组核对')[1]).toEqual([1, '阈值内', 2, 3, 1, 1, '', '001', '0.01']);
    expect(rows('字段差异')[1]).toEqual([2, 3, 2, 'tax', '-0.01', 'string', 'tax', '0.01', 'string', '0.02', '0.01']);
    expect(rows('字段差异')[2].slice(-2)).toEqual(['19999999999999.98', '0.01']);
  });

  it('never treats blanks as zero or pairs duplicates; keeps cached formulas and excess precision under review', async () => {
    const a = await source('id,v\na,\nb,1.001\nc,2\nc,2\nd,0\ne,1.00\nf,NA\ng,1.01');
    const wb = utils.book_new();
    const sheet = utils.aoa_to_sheet([['id','v'],['a',0],['b',1],['c',2],['d',0],['e',1],['g',1]]);
    sheet.B5.f = '1-1';
    utils.book_append_sheet(wb, sheet, 'source');
    const b = await readSourceTable(new File([write(wb, { type: 'array', bookType: 'xlsx' })], 'b.xlsx'));
    const zero = { ...numeric, tolerance: '0' };
    const result = reconcile([a, b], zero);
    expect(result.counts).toEqual({ same: 1, changed: 1, review: 5, onlyA: 0, onlyB: 0 });
    expect(result.groups.slice(0, 4).map(group => group.reasons)).toEqual([['amount'], ['amount'], ['duplicate'], ['formula']]);
    const book = read(exportReport([a, b], zero, result, true));
    expect(book.Sheets['A 待核对原行'].F2.v).toContain('v: 金额为空');
    expect(book.Sheets['B 待核对原行'].F5.v).toContain('公式未作数值依据');
    expect(reconcile([a, b], numeric).counts).toEqual({ same: 0, changed: 4, review: 2, onlyA: 1, onlyB: 0 });
  });
});
