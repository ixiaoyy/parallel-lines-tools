import type { CompareSuccess } from './compare';

export interface ReportTable {
  name: string;
  headers: string[];
  rows: (string | number | null)[][];
}

/** 同一份快照同时供屏幕与下载使用。保留两边各自的写法、原始行号和重复次数。 */
export function makeReport(result: CompareSuccess, zh: boolean) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const { both, onlyA, onlyB, duplicates, options } = result.trace;
  const matches: ReportTable = {
    name: msg('逐行核对', 'Comparison'),
    headers: zh ? ['结果', 'A 原行', 'A 原文', 'B 原行', 'B 原文']
      : ['Result', 'Row A', 'Original A', 'Row B', 'Original B'],
    rows: [
      ...both.map(({ a, b }) => [msg('两边都有', 'In both'), a.line, a.raw, b.line, b.raw]),
      ...onlyA.map(a => [msg('仅 A 有', 'Only in A'), a.line, a.raw, null, null]),
      ...onlyB.map(b => [msg('仅 B 有', 'Only in B'), null, null, b.line, b.raw])
    ]
  };
  const repetitions: ReportTable = {
    name: msg('重复项', 'Duplicates'),
    headers: zh ? ['名单', '首次行号', '出现次数', '原行', '原文', '参与核对']
      : ['List', 'First row', 'Occurrences', 'Row', 'Original', 'Included'],
    rows: duplicates.flatMap(({ side, items }) => items.map((item, index) => [
      side, items[0].line, items.length, item.line, item.raw,
      !options.dedupe || index === 0 ? msg('是', 'Yes') : msg('否', 'No')
    ]))
  };
  const rules: ReportTable = {
    name: msg('核对规则', 'Rules'),
    headers: zh ? ['项目', '名单 A', '名单 B'] : ['Metric', 'List A', 'List B'],
    rows: [
      [msg('有效条目', 'Nonempty entries'), result.countA + result.removedA, result.countB + result.removedB],
      [msg('忽略空行', 'Blank lines ignored'), result.blankA, result.blankB],
      [msg('去重移出', 'Removed by deduplication'), result.removedA, result.removedB],
      [msg('参与核对', 'Compared'), result.countA, result.countB],
      [msg('分别按整行去首尾空格，保留内部空格和前导零', 'Trim ends only; preserve leading zeros and internal spaces')],
      [options.dedupe ? msg('每侧只取首次出现', 'Keep first occurrence per list') : msg('按出现次序一一配对', 'Pair by occurrence')],
      [options.ignoreCase ? msg('忽略英文大小写', 'Ignore ASCII case') : msg('区分大小写', 'Case sensitive')]
    ]
  };
  const tables = [matches, repetitions, rules];
  // Excel 单格不能无损容纳超长原文。先告知格式变化，不能截短匹配值或原行。
  const long = matches.rows.some(row => row.some(v => typeof v === 'string' && v.length > 32767)) ||
    repetitions.rows.some(row => row.some(v => typeof v === 'string' && v.length > 32767));
  return { tables, long };
}

/** 只接受已完成的本地核对结果。文本作为字符串单元格，不转换编号或执行公式。 */
export async function reportBlob(report: ReturnType<typeof makeReport>): Promise<Blob> {
  if (report.long) return new Blob([JSON.stringify(report.tables)], { type: 'application/json' });
  const { utils, write } = await import('xlsx');
  const workbook = utils.book_new();
  for (const table of report.tables) {
    const sheet = utils.aoa_to_sheet([table.headers, ...table.rows], { dense: true });
    sheet['!cols'] = table.headers.map((_, i) => ({
      wch: table === report.tables[2] && !i ? 52 : i === 2 || i === 4 ? 32 : 18
    }));
    utils.book_append_sheet(workbook, sheet, table.name);
  }
  const data: ArrayBuffer = write(workbook, { type: 'array', bookType: 'xlsx', compression: true });
  return new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
