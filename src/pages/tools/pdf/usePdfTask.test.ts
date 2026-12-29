import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from './pdfTask.worker';
import { usePdfTask } from './usePdfTask';

const reads: { id: number; finish: (pages: number | 'invalid') => void }[] = [];
const merges: { ids: number[]; finish: (file: File) => void }[] = [];
const pdf = (name: string) => new File(['fixture'], name, { type: 'application/pdf' });

/** 保存派发时的回调，允许在移除、取消或重试后模拟已排队的迟到消息。 */
class ManualWorker {
  onmessage: ((event: MessageEvent<Response>) => void) | null = null;
  terminate = vi.fn();

  postMessage(request: Request) {
    const handler = this.onmessage;
    const reply = (data: Response) => act(() => {
      handler?.(new MessageEvent<Response>('message', { data }));
    });
    if (request.type === 'read') {
      const { id } = request.source;
      reads.push({ id, finish: pages => reply({
        type: 'read', info: [pages === 'invalid' ? { id, issue: pages } : { id, pages }]
      }) });
    } else if (request.type === 'merge') {
      merges.push({
        ids: request.sources.map(item => item.id),
        finish: file => reply({ type: 'saved', file })
      });
    }
    // release 只回收缓存，不产生读取或导出回执。
  }
}

beforeEach(() => {
  reads.length = merges.length = 0;
  vi.stubGlobal('Worker', ManualWorker);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PDF 清单变更与迟到回执', () => {
  it('追加不丢已有进度；移除在读项并调序后只按当前清单合并', async () => {
    const { result } = renderHook(usePdfTask);
    act(() => result.current.select([pdf('same.pdf'), pdf('b.pdf')], true));
    const [a, b] = result.current.sources;
    reads[0].finish(2);
    act(() => result.current.select([pdf('same.pdf')], true));
    const c = result.current.sources[2];
    expect(result.current.byId.get(a.id)).toMatchObject({ pages: 2 });
    expect(reads.map(r => r.id)).toEqual([a.id, b.id]);

    act(() => result.current.change([c, a]));
    reads[1].finish(99);
    expect(result.current.byId.has(b.id)).toBe(false);
    expect(result.current.ready).toBe(false);
    expect(reads.map(r => r.id)).toEqual([a.id, b.id, c.id]);
    reads[2].finish(3);
    expect(result.current.total).toBe(5);
    expect(result.current.ready).toBe(true);
    const controller = new AbortController();
    let first!: Promise<File>;
    act(() => { first = result.current.save(controller.signal); });
    await expect(result.current.save(controller.signal)).rejects.toThrow('invalid_file');
    expect(merges.map(m => m.ids)).toEqual([[c.id, a.id]]);
    const output = pdf('merged.pdf');
    merges[0].finish(output);
    expect(await first).toBe(output);

    act(() => result.current.change([a, c]));
    expect(result.current.ready).toBe(true);
    let second!: Promise<File>;
    act(() => { second = result.current.save(controller.signal); });
    expect(merges[1].ids).toEqual([a.id, c.id]);
    expect(reads).toHaveLength(3);
    act(() => controller.abort());
    merges[1].finish(pdf('late.pdf'));
    await expect(second).rejects.toThrow('pdf_failed');
    expect(await first).toBe(output);
  });

  it('取消后重试同一文件，旧回执不能使新请求提前就绪', () => {
    const { result } = renderHook(usePdfTask);
    act(() => result.current.select([pdf('a.pdf')], true));
    act(() => result.current.cancel());
    act(() => result.current.retry());
    reads[0].finish(90);
    expect(result.current.ready).toBe(false);
    expect(result.current.total).toBe(0);
    reads[1].finish(4);
    expect(result.current.ready).toBe(true);
    expect(result.current.total).toBe(4);
  });

  it('坏文件阻止导出，移除后不重新读取已通过的文件', () => {
    const { result } = renderHook(usePdfTask);
    act(() => result.current.select([pdf('good.pdf'), pdf('bad.pdf')], true));
    const [good, bad] = result.current.sources;
    reads[0].finish(6);
    reads[1].finish('invalid');
    expect(result.current.ready).toBe(false);
    expect(result.current.byId.get(bad.id)).toMatchObject({ issue: 'invalid' });
    act(() => result.current.change([good]));
    expect(result.current.byId.has(bad.id)).toBe(false);
    expect(result.current.ready).toBe(true);
    expect(result.current.total).toBe(6);
    expect(reads).toHaveLength(2);
  });
});
