type Interval = [number, number];
export type Selection = { ranges: Interval[]; count: number; summary: string };

/** 按原文档顺序合并重复、相邻或交叠的范围。预览只计算区间，不展开所有页。 */
function collect(intervals: Interval[]): Selection {
  const ranges: Interval[] = [];
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  return {
    ranges,
    count: ranges.reduce((sum, [a, b]) => sum + b - a + 1, 0),
    summary: ranges.map(([a, b]) => a === b ? String(a) : a + '–' + b).join(', ')
  };
}

/** 页码从 1 开始。缺少总页数时只检查语法；留空只在手动表单表示全部。 */
export function selection(text: string, total?: number, strict = true) {
  const value = text.normalize('NFKC').trim();
  if (!value) return collect(total ? [[1, total]] : []);
  const intervals: Interval[] = [];
  for (const part of value.split(/[,、]/)) {
    const match = /^(\d+)(?:\s*[-–—至到]\s*(\d+))?$/.exec(part.trim());
    if (!match) {
      if (strict) return 'syntax' as const;
      continue;
    }
    const a = Number(match[1]);
    const b = Number(match[2] ?? match[1]);
    const start = Math.min(a, b);
    const end = Math.max(a, b);
    if (start < 1 || !Number.isSafeInteger(end) || (total !== undefined && end > total)) {
      if (strict) return 'outside' as const;
    }
    if (total === undefined || (start <= total && end >= 1)) {
      intervals.push([Math.max(start, 1), Math.min(end, total ?? end)]);
    }
  }
  return collect(intervals);
}

/** 只拆开或并入被点到的页段。未手选时从一页开始，不展开整份 PDF 的页码。 */
export function togglePage(chosen: Selection | undefined, page: number): string {
  if (!chosen) return String(page);
  const ranges: Interval[] = [];
  let removed = false;
  for (const [lo, hi] of chosen.ranges) {
    if (page < lo || page > hi) ranges.push([lo, hi]);
    else {
      removed = true;
      if (page > lo) ranges.push([lo, page - 1]);
      if (page < hi) ranges.push([page + 1, hi]);
    }
  }
  if (!removed || !ranges.length) ranges.push([page, page]);
  return collect(ranges).summary;
}

/** 仅在已核对文件页数、准备复制时展开为从 1 开始的实际页码。 */
export function pageNumbers({ ranges }: Selection): number[] {
  const pages: number[] = [];
  for (const [first, last] of ranges) {
    for (let page = first; page <= last; page++) pages.push(page);
  }
  return pages;
}

/** 工作台只能预填单个已版本化的页码字段；坏链接不能降级成默认提取整份。 */
export function deskPages(hash: string): string | null {
  if (!hash.startsWith('#desk-pdf-')) return '';
  const prefix = '#desk-pdf-v1?';
  if (!hash.startsWith(prefix) || hash.length > 640) return null;
  const params = new URLSearchParams(hash.slice(prefix.length));
  const pages = params.get('pages');
  if ([...params].length !== 1 || !pages || !/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(pages)) return null;
  return typeof selection(pages) === 'string' ? null : pages;
}
