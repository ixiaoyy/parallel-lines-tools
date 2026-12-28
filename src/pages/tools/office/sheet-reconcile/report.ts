import { utils, write } from 'xlsx';
import { previewValue } from '../excel-merge/service';
import type { Cell } from '../excel-merge/table';
import { amountText, ReconcileError, statuses, valueType, type Reconciliation, type Rules, type Status, type Tables } from './reconcile';
import { reasonLabel, statusLabel } from './wording';

export function displayValue(cell: Cell | null) {
  return cell?.dateFormat ? `${previewValue(cell)} [${cell.value}; ${cell.dateFormat}]` : previewValue(cell);
}

/** 有中间表时，按 A、B 顺序提供每一行的全部原始位置。 */
export type Lineage = (string[][] | undefined)[];

/** 报表独立于筛选和分页；仅经过文件中心中间表时追加可回查的原件位置。 */
export function exportReport(tables: Tables, rules: Rules, result: Reconciliation, zh: boolean, origins: Lineage = []): ArrayBuffer {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const n = zh ? 0 : 1;
  const [a, b] = tables;
  const columns = [...rules.keys, ...rules.values];
  // 金额在阈值内不等于原值完全相同；仅显式金额规则改变状态名称及明细列。
  const amounts = rules.tolerance !== undefined;
  const statusName = (status: Status) => {
    if (amounts && status === 'same') return msg('阈值内', 'Within tolerance');
    if (amounts && status === 'changed') return msg('超过阈值', 'Above tolerance');
    return statusLabel[status][n];
  };
  const width = 6 + columns.length;
  // 先限明细展开量，不按预览页截断任何结果。
  const cells = result.groups.reduce((total, group) =>
    total + (amounts ? 8 : 7) + rules.keys.length + (amounts ? 11 : 9) * group.changes.length +
    (group.status === 'review' || group.status === 'onlyA' || group.status === 'onlyB'
      ? width * (group.rows[0].length + group.rows[1].length) : 0), 300 + columns.length * 8);
  const links = origins.reduce((sum, rows) => sum + (rows?.reduce((n, row) => n + row.length, 0) ?? 0), 0);
  if (cells + (links ? (links + 1) * 3 : 0) > 900_000) throw new ReconcileError('reportSize');

  const summary = [
    [msg('表 A', 'Table A'), a.filename, a.rows.length],
    [msg('表 B', 'Table B'), b.filename, b.rows.length],
    [msg('关联键为空或异常的原表行数', 'Source rows with missing or invalid keys'), a.filename, result.unresolved[0], b.filename, result.unresolved[1]],
    [msg('仅 A／B 只比较可识别的键。空键、异常键不能证明另一侧确实没有记录。', 'A/B-only compares known keys. Rows with unusable keys may still correspond to one-sided records.')],
    [msg('各状态计数按键组；无法识别的键逐原表行计数。', 'Counts are by key group, or by source row if the key is unusable.')],
    [msg('核对字段', 'Compared values'), amounts
      ? msg('各列按整数分比较，绝对差超过 ' + rules.tolerance + ' 才算差异；空值或无效金额待复核。',
        'Compare amounts in cents. Absolute differences above ' + rules.tolerance + ' count as changes. Review missing or invalid amounts.')
      : rules.literal
      ? msg('文本和数字可按完全相同的字面匹配', 'Identical number and text literals match')
      : msg('类型和原值均须一致', 'Exact value and type')],
    [msg('键去除首尾空白', 'Trim key whitespace'), rules.trimKeys ? msg('是', 'Yes') : msg('否', 'No')],
    [msg('日期或时间的 Excel 序列值和格式均须一致；未计算或采用公式缓存。', 'Dates and times require identical serial values and formats. Formula values and caches are not used.')],
    ...statuses.map(status => [statusName(status), result.counts[status]]),
    [],
    [msg('映射用途', 'Mapping role'), msg('A 字段', 'A column'), msg('B 字段', 'B column')],
    ...columns.map(([left, right], i) =>
      [i < rules.keys.length ? msg('关联键', 'Key') : msg('核对字段', 'Comparison'), a.headers[left], b.headers[right]])
  ];
  const id = msg('核对编号', 'Case ID');
  const state = msg('状态', 'Status');
  const cases: (string | number)[][] = [[id, state, msg('A 首行', 'First A row'), msg('B 首行', 'First B row'),
    msg('A 行数', 'A row count'), msg('B 行数', 'B row count'), msg('待复核原因', 'Reasons'),
    ...rules.keys.map((_, index) => `${msg('关联键', 'Key')} ${index + 1}`),
    ...(amounts ? [msg('最大绝对差', 'Maximum absolute difference')] : [])]];
  const changes: (string | number)[][] = [[id, msg('A 原行', 'A row'), msg('B 原行', 'B row'),
    msg('A 字段', 'A column'), msg('A 原值', 'A value'), msg('A 类型', 'A type'),
    msg('B 字段', 'B column'), msg('B 原值', 'B value'), msg('B 类型', 'B type'),
    ...(amounts ? [msg('绝对差', 'Absolute difference'), msg('阈值', 'Tolerance')] : [])]];
  const evidence = tables.map((table, side): (string | number)[][] => [[id, state, msg('原表行号', 'Source row'),
    msg('原因', 'Reasons'), msg('异常字段数', 'Invalid columns'), msg('异常字段（列名：原因）', 'Invalid columns (label: reason)'),
    ...columns.map(pair => table.headers[pair[side]])]]);
  for (const group of result.groups) {
    const [left, right] = group.rows;
    const label = statusName(group.status);
    const reasons = group.reasons.map(reason => reasonLabel[reason][n]).join('; ');
    const keySide = left.length ? 0 : 1;
    const keyRow = tables[keySide].rows[group.rows[keySide][0].index];
    cases.push([group.id, label, left[0]?.line ?? '', right[0]?.line ?? '', left.length, right.length, reasons,
      ...rules.keys.map(pair => displayValue(keyRow[pair[keySide]])),
      ...(amounts ? [group.amounts ? amountText(group.amounts.max) : ''] : [])]);
    for (const [i, [ac, bc]] of group.changes.entries()) {
      const av = a.rows[left[0].index][ac];
      const bv = b.rows[right[0].index][bc];
      changes.push([group.id, left[0].line, right[0].line,
        a.headers[ac], displayValue(av), valueType(av), b.headers[bc], displayValue(bv), valueType(bv),
        ...(group.amounts ? [amountText(group.amounts.excess[i]), rules.tolerance!] : [])]);
    }
    if (group.status === 'same' || group.status === 'changed') continue;
    for (const side of [0, 1] as const) {
      const table = tables[side];
      for (const member of group.rows[side]) {
        const details = member.notes.map(note => `${table.headers[note.column]}: ${reasonLabel[note.reason][n]}`);
        evidence[side].push([group.id, label, member.line, reasons, details.length, details.join('; '),
          ...columns.map(pair => displayValue(table.rows[member.index][pair[side]]))]);
      }
    }
  }
  const book = utils.book_new();
  const append = (name: string, rows: (string | number)[][]) => {
    // 原文（包括以等号开头的 CSV 字段）使用字符串单元格，不写成可执行公式。
    if (rows.some(row => row.some(value => typeof value === 'string' && value.length > 32767)))
      throw new ReconcileError('reportSize');
    utils.book_append_sheet(book, utils.aoa_to_sheet(rows, { dense: true }), name);
  };
  append(msg('核对概览', 'Overview'), summary);
  append(msg('逐组核对', 'Cases'), cases);
  append(msg('字段差异', 'Field changes'), changes);
  append(msg('A 待核对原行', 'A source rows'), evidence[0]);
  append(msg('B 待核对原行', 'B source rows'), evidence[1]);
  if (links) {
    // 结果首行是表头，数据从第 2 行开始；去重后同一行可回查多个原始位置。
    const locations: (string | number)[][] = [[msg('表', 'Table'), msg('中间表行号', 'Intermediate row'), msg('原始位置', 'Source')]];
    origins.forEach((rows, side) => rows?.forEach((items, i) => {
      for (const position of items) locations.push([side ? 'B' : 'A', i + 2, position]);
    }));
    append(msg('原件位置', 'Sources'), locations);
  }
  return write(book, { type: 'array', bookType: 'xlsx', compression: true });
}
