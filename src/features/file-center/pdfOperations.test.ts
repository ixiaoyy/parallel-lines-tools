import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import type { Request, Response } from '../../pages/tools/pdf/pdfTask.worker';
import { processPdf } from './pdfOperations';

const signal = () => new AbortController().signal;
const fixture = (name = 'same.PDF') => new File(['fixture'], name);
const merge = { op: 'merge' } as const;
const extract = (pages: string) => ({ op: 'extract', pages } as const);

/** 每次加载全新的真实 Worker 处理器，隔离文档缓存；只替换线程消息投递，不替换校验和 PDF 库。 */
async function connect() {
  vi.resetModules();
  const port = { location: window.location, onmessage: undefined as undefined | ((event: { data: Request }) => void),
    postMessage: (_data: Response) => {} };
  vi.stubGlobal('self', port);
  await import('../../pages/tools/pdf/pdfTask.worker');
  vi.stubGlobal('Worker', class {
    onmessage?: (event: { data: Response }) => void;
    postMessage(data: Request) {
      port.postMessage = reply => this.onmessage?.({ data: reply });
      port.onmessage!({ data });
    }
    terminate() {}
  });
}

/** 以不同宽度标记原页，合并、去重后独立回读页序，不把声明的页数当作实际结果。 */
async function source(widths: number[], protection?: 'Perms' | 'Encrypt') {
  const pdf = await PDFDocument.create();
  for (const width of widths) pdf.addPage([width, 200]);
  if (protection === 'Perms') pdf.catalog.set(PDFName.of('Perms'), pdf.context.obj({}));
  // 仅构造解析器识别的加密标志，验证禁止导出的路径，不模拟真实密文。
  if (protection === 'Encrypt') pdf.context.trailerInfo.Encrypt = pdf.context.register(pdf.context.obj({}));
  const bytes = await pdf.save({ addDefaultPage: false });
  return new File([bytes as Uint8Array<ArrayBuffer>], 'same.PDF', { type: 'application/pdf' });
}

async function widths(file: File) {
  const doc = await PDFDocument.load(await file.arrayBuffer());
  return doc.getPages().map(page => page.getWidth());
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('file center PDF operations', () => {
  it('orders same-named inputs and validates extraction against the full merged document', async () => {
    const a = await source([210, 220, 230]), b = await source([310, 320]);
    await connect();
    const combined = await processPdf([b, a], merge, signal());
    expect(combined.pages).toBe(5);
    expect(await widths(combined.file)).toEqual([310, 320, 210, 220, 230]);
    await connect();
    const picked = await processPdf([combined.file], extract('５、３–２、３'), signal());
    expect(picked.pages).toBe(3);
    expect(await widths(picked.file)).toEqual([320, 210, 230]);
    await connect();
    await expect(processPdf([combined.file], extract('1,3-6'), signal())).rejects.toThrow('outside');
    await connect();
    await expect(processPdf([combined.file], extract('1,x'), signal())).rejects.toThrow('syntax');
  });

  it('never skips a corrupt, restricted or zero-page input', async () => {
    const first = await source([210]);
    for (const [bad, reason] of [
      [fixture(), 'invalid_file'], [await source([240], 'Perms'), 'restricted'],
      [await source([240], 'Encrypt'), 'encrypted'], [await source([]), 'invalid_file']
    ] as const) {
      await connect();
      await expect(processPdf([first, bad, first], merge, signal())).rejects.toThrow(reason);
    }
  });

  it('selects the final page of an existing PDF beyond the image-conversion limit', async () => {
    const pdf = await source(Array.from({ length: 64 }, (_, i) => 180 + i));
    const file = new File([pdf], 'document', { type: 'application/pdf' });
    await connect();
    const picked = await processPdf([file], extract('64'), signal());
    expect(picked.pages).toBe(1);
    expect(await widths(picked.file)).toEqual([243]);
  });

  it('rejects ambiguous input rather than copying the whole document', async () => {
    const file = fixture();
    await expect(processPdf([file], merge, signal())).rejects.toThrow('file_count');
    await expect(processPdf(Array(21).fill(file), merge, signal())).rejects.toThrow('file_count');
    await expect(processPdf([file, file], extract('1'), signal())).rejects.toThrow('file_count');
    await expect(processPdf([file], extract('    '), signal())).rejects.toThrow('syntax');
    await expect(processPdf([new File([], 'empty.pdf')], extract('1'), signal())).rejects.toThrow('invalid_file');
  });

  it('shares one two-minute deadline across all steps, terminates once and ignores late messages', async () => {
    vi.useFakeTimers();
    const requests: Request[] = [];
    const terminated = vi.fn();
    let reply!: (event: { data: Response }) => void;
    vi.stubGlobal('Worker', class {
      onmessage!: typeof reply;
      postMessage(data: Request) { requests.push(data); reply = this.onmessage; }
      terminate = terminated;
    });
    const job = processPdf([fixture(), fixture()], merge, signal());
    vi.advanceTimersByTime(119000);
    reply({ data: { type: 'read', info: [{ id: 0, pages: 6 }] } });
    reply({ data: { type: 'read', info: [{ id: 1, pages: 2 }] } });
    expect(requests.map(x => x.type)).toEqual(['read', 'read', 'merge']);
    vi.advanceTimersByTime(1000);
    await expect(job).rejects.toThrow('timeout');
    const late = reply;
    const controller = new AbortController();
    const second = processPdf([fixture()], extract('1'), controller.signal);
    late({ data: { type: 'saved', file: new File(['late'], 'old.pdf', { type: 'application/pdf' }) } });
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    reply({ data: { type: 'read', info: [{ id: 0, pages: 9 }] } });
    expect(requests).toHaveLength(4);
    expect(terminated).toHaveBeenCalledTimes(2);
  });
});
