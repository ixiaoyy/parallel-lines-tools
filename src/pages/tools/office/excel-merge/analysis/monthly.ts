import { SSF } from 'xlsx';
import type { Cell, Row } from '../table';
import type { review } from '../review';

export type Reviewed = ReturnType<typeof review>;
export type Columns = { date: number; group: number; amount: number };
export type Exclusion = 'date' | 'amount' | 'group' | 'formula' | 'cellError' | 'removed';
export interface Entry {
  file: string;
  line: number;
  date: Cell | null;
  item: Cell | null;
  amount: Cell | null;
}
export type Skipped = Entry & { reason: Exclusion };
export type Included = Entry & { cents: number; month: string; name: string };
export interface Total {
  month: string;
  name: string;
  code: number;
  cents: number;
  entries: Included[];
  firstRow: number;
  prior?: { row: number; cents: number };
  delta?: number;
}
export const maxCents = 999_999_999_999_999;

/** 按原表日历归月。只接受完整日期后的无时区时刻，不通过设备时区换月。 */
export function monthOf(cell: Cell | null): string | null {
  if (!cell || typeof cell.value === 'boolean') return null;
  let raw = String(cell.value).trim();
  if (cell.dateFormat) {
    // 读表时已统一到 1900 基准。颜色 [Red]、转义字符和引号内的单位都不是日期标记。
    const format = cell.dateFormat.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    if (!/[yd]/i.test(format) || typeof cell.value !== 'number') return null;
    raw = SSF.format('yyyy-mm-dd', cell.value);
  }
  // 与 2026-01-01 00:00、2026-01-01T00:00:00.000 一类导出值兼容，不能截断坏时间。
  const clock = /(?: +|T)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.exec(raw);
  if (clock) raw = raw.slice(0, clock.index);
  const date = raw.replace(/^(\d{4})年(\d{1,2})(?:月(?:(\d{1,2})日?)?)?$/,
    (_, year, month, day) => year + '-' + month + (day ? '-' + day : ''));
  const parts = /^(\d{4})(?:([-/.])(\d{1,2})(?:\2(\d{1,2}))?|(\d{2})(\d{2})?)$/.exec(date);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[3] ?? parts[5]);
  const dayPart = parts[4] ?? parts[6];
  if (clock && !dayPart) return null;
  const day = Number(dayPart ?? 1);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  return year + '-' + String(month).padStart(2, '0');
}

/** 从十进制字符构造整数分。空白不作零，最多两位小数，不舍入文本或猜测币种。 */
export function centsOf(cell: Cell | null): number | null {
  if (!cell || cell.dateFormat || typeof cell.value === 'boolean') return null;
  const match = /^([+-]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(String(cell.value).trim());
  if (!match) return null;
  const cents = Number(match[2].replaceAll(',', '') + (match[3] ?? '').padEnd(2, '0'));
  if (cents > maxCents) return null;
  return match[1] === '-' && cents ? -cents : cents;
}

/** 只比较紧邻的自然月；没有上月记录不能推断其销售额为零。 */
function previous(month: string) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0');
}

/** 以来源行和确认后的字段为唯一计算依据，预览与导出共用顺序和金额。 */
export function analyze(data: Pick<Reviewed, 'result' | 'origins' | 'input' | 'removed' | 'notes' | 'needsDecision'>, columns: Columns) {
  const { date, group, amount } = columns;
  if (data.needsDecision || date < 0 || amount < 0 || group < -1 ||
      Math.max(date, group, amount) >= data.result.headers.length - 1 ||
      new Set([date, group, amount]).size !== 3) throw new Error('columns');
  const labels = data.result.headers;
  const fields = { date: labels[date], group: labels[group], amount: labels[amount] };
  const skipped: Skipped[] = [];
  const groups = new Map<string, Map<string, Included[]>>();
  const codes = new Map<string, number>();
  let magnitude = 0;

  const entry = (row: Row, line: number): Entry => ({
    file: String(row[row.length - 1]!.value), line,
    date: row[date], item: group < 0 ? null : row[group], amount: row[amount]
  });

  data.result.rows.forEach((row, index) => {
    const { line, issue } = data.origins[index];
    const raw = entry(row, line);
    const month = monthOf(raw.date);
    const cents = centsOf(raw.amount);
    const name = raw.item ? String(raw.item.value) : '';
    if (issue || !month || cents === null || (group >= 0 && !name.trim())) {
      const reason = issue ?? (!month ? 'date' : cents === null ? 'amount' : 'group');
      skipped.push({ ...raw, reason });
      return;
    }
    // 把绝对值之和也限制在 Excel 的 15 位有效数字内，避免正负抵消掩盖精度丢失。
    magnitude += Math.abs(cents);
    if (magnitude > maxCents) throw new Error('overflow');
    if (!codes.has(name)) codes.set(name, codes.size + 1);
    const bucket = groups.get(month) ?? new Map<string, Included[]>();
    const rows = bucket.get(name) ?? [];
    rows.push({ ...raw, month, name, cents });
    bucket.set(name, rows);
    groups.set(month, bucket);
  });
  // 去重移出的行仍可追溯，但不再计入汇总。
  for (const note of data.notes) {
    if (note.removed) skipped.push({ ...entry(note.row, note.line), reason: 'removed' });
  }

  const months: Total[] = [];
  const products: Total[] = [];
  const included: Included[] = [];
  const priorGroups = new Map<string, { month: string; cents: number; row: number }>();
  for (const month of [...groups.keys()].sort()) {
    const before = previous(month);
    const firstRow = included.length + 2;
    const entries: Included[] = [];
    let sum = 0;
    for (const [name, rows] of groups.get(month)!) {
      const cents = rows.reduce((value, row) => value + row.cents, 0);
      const earlier = priorGroups.get(name);
      const prior = earlier?.month === before ? { row: earlier.row, cents: earlier.cents } : undefined;
      products.push({
        month, name, code: codes.get(name)!, cents, entries: rows, firstRow: included.length + 2,
        prior, delta: prior && cents - prior.cents
      });
      priorGroups.set(name, { month, cents, row: products.length + 1 });
      included.push(...rows);
      entries.push(...rows);
      sum += cents;
    }
    const last = months[months.length - 1];
    const prior = last?.month === before ? { row: months.length + 1, cents: last.cents } : undefined;
    months.push({
      month, name: '', code: 0, cents: sum, entries, firstRow,
      prior, delta: prior && sum - prior.cents
    });
  }

  const declines = group < 0 ? [] : products.filter(p => p.delta !== undefined && p.delta < 0)
    .sort((a, b) => a.delta! - b.delta! || a.month.localeCompare(b.month) || a.code - b.code);
  return { fields, months, products, included, skipped, declines, input: data.input, removed: data.removed };
}

export type Analysis = ReturnType<typeof analyze>;

/** 同一数据快照最多分享最近 12 个有数据的月份与全期降额最大的 5 组。无原表自由文本。 */
export function summaryOf(report: Analysis) {
  return {
    type: 'desk-monthly-v1',
    periods: report.months.length,
    invalid: report.skipped.length - report.removed,
    removed: report.removed,
    months: report.months.slice(-12).map(t => [t.month, t.cents, t.entries.length]),
    drops: report.declines.slice(0, 5).map(t => [t.month, t.code, t.prior!.cents, t.cents, t.delta])
  };
}
