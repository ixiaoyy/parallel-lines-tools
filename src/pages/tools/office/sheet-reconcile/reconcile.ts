import type { SourceTable } from '../excel-merge/service';
import type { Cell, CellIssue } from '../excel-merge/table';
import { centsOf } from '../excel-merge/analysis/monthly';

export type Tables = [SourceTable, SourceTable];
export type Pair = [number, number];
export type Rules = { keys: Pair[]; values: Pair[]; trimKeys: boolean; literal: boolean; tolerance?: string };
export const statuses = ['same', 'changed', 'onlyA', 'onlyB', 'review'] as const;
export type Status = (typeof statuses)[number];
export const pageSize = 20;
export type Issue = 'mapping' | 'size' | 'empty' | 'reportSize' | 'unexpected';
export class ReconcileError extends Error {
  constructor(readonly issue: Issue) { super(issue); }
}
export type Reason = 'blankKey' | 'duplicate' | 'amount' | CellIssue;
export type InputRow = { index: number; line: number; notes: { column: number; reason: Reason }[]; cents?: number[] };
export type Case = {
  id: number;
  status: Status;
  rows: [InputRow[], InputRow[]];
  changes: Pair[];
  reasons: Reason[];
  amounts?: { max: number; excess: number[] };
};

/** 显式金额规则只接收非负十进制文本。空值、单位、符号和多余小数不按零处理。 */
export function toleranceCents(value: unknown): number | null {
  return typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value) ? centsOf({ value }) : null;
}

/** 将整数分还原为精确的十进制文本，避免大额正负相减超过 Excel 的有效位数。 */
export function amountText(cents: number) {
  const digits = String(cents).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

/** 键和对照字段均是一对一映射；空、越界、重复占用的列不能执行。 */
export function validRules(rules: Rules, columns: [number, number]) {
  if (rules.keys.length < 1 || rules.keys.length > 3 || !rules.values.length) return false;
  if ('tolerance' in rules && toleranceCents(rules.tolerance) === null) return false;
  const used = [new Set<number>(), new Set<number>()];
  return [...rules.keys, ...rules.values].every(pair => pair.every((column, side) => {
    if (!Number.isInteger(column) || column < 0 || column >= columns[side] || used[side].has(column)) return false;
    used[side].add(column);
    return true;
  }));
}

/** 连键允许数字和同字面的文本相遇，不转数值或丢掉前导零；日期保留序列值和格式。 */
function token(cell: Cell | null, literal: boolean, trim = false) {
  if (cell === null) return [null];
  if (cell.dateFormat) return ['date', cell.dateFormat, cell.value];
  const value = cell.value;
  if (typeof value === 'string' || (literal && typeof value === 'number')) {
    const text = String(value);
    return ['string', trim ? text.trim() : text];
  }
  return [typeof value, value];
}

/** 按完整键分组。重复键或参与比较的异常值不猜测配对，另一侧成员也留下复核。 */
export function reconcile(tables: Tables, rules: Rules) {
  if (!validRules(rules, [tables[0].headers.length, tables[1].headers.length]))
    throw new ReconcileError('mapping');
  const cases = new Map<string, Case>();
  const threshold = toleranceCents(rules.tolerance);
  const unresolved: [number, number] = [0, 0];
  for (const side of [0, 1] as const) {
    const source = tables[side];
    const keys = rules.keys.map(pair => pair[side]);
    const relevant = new Set([...keys, ...rules.values.map(pair => pair[side])]);
    source.rows.forEach((row, index) => {
      const origin = source.origins[index];
      const notes: InputRow['notes'] = (origin.diagnostics ?? [])
        .filter(issue => relevant.has(issue.column))
        .map(({ column, issue }) => ({ column, reason: issue }));
      const badKey = keys.some(column => notes.some(note => note.column === column));
      for (const column of keys) {
        const value = row[column]?.value;
        if ((value == null || (typeof value === 'string' && value.trim() === '')) &&
            !notes.some(note => note.column === column)) notes.push({ column, reason: 'blankKey' });
      }
      const known = !badKey && !notes.some(note => note.reason === 'blankKey');
      // 以结构化元组编码，字段中的分隔符或换行不会使两个组合键相撞。
      const key = known ? JSON.stringify(keys.map(column => token(row[column], true, rules.trimKeys))) : `?${side}:${index}`;
      if (!known) unresolved[side]++;
      let group = cases.get(key);
      if (!group) {
        group = { id: cases.size + 1, rows: [[], []], changes: [], reasons: [], status: 'review' };
        cases.set(key, group);
      }
      const member: InputRow = { index, line: origin.line, notes };
      // 每侧独立检查金额，单侧缺失或重复键也要留下具体异常行；原有公式、错误值原因优先。
      if (threshold !== null) {
        member.cents = [];
        for (const pair of rules.values) {
          const column = pair[side];
          if (notes.some(note => note.column === column)) continue;
          const amount = centsOf(row[column]);
          if (amount === null) notes.push({ column, reason: 'amount' });
          else member.cents.push(amount);
        }
      }
      group.rows[side].push(member);
    });
  }
  const groups = [...cases.values()];
  const counts: Record<Status, number> = { same: 0, changed: 0, onlyA: 0, onlyB: 0, review: 0 };
  for (const group of groups) {
    const [a, b] = group.rows;
    const reasons = new Set<Reason>();
    if (a.length > 1 || b.length > 1) reasons.add('duplicate');
    for (const source of group.rows) for (const row of source) for (const note of row.notes) reasons.add(note.reason);
    if (reasons.size) group.reasons = [...reasons];
    else if (!a.length || !b.length) group.status = a.length ? 'onlyA' : 'onlyB';
    else if (threshold !== null) {
      // 仅两侧各一行且所有金额均有效时计算。每项至多 15 位整数分，绝对差仍在安全整数范围。
      const excess: number[] = [];
      let max = 0;
      rules.values.forEach((pair, i) => {
        const delta = Math.abs(a[0].cents![i] - b[0].cents![i]);
        max = Math.max(max, delta);
        if (delta > threshold) { group.changes.push(pair); excess.push(delta); }
      });
      group.amounts = { max, excess };
      group.status = excess.length ? 'changed' : 'same';
    } else {
      const aRow = tables[0].rows[a[0].index];
      const bRow = tables[1].rows[b[0].index];
      group.changes = rules.values.filter(([left, right]) =>
        JSON.stringify(token(aRow[left], rules.literal)) !== JSON.stringify(token(bRow[right], rules.literal)));
      group.status = group.changes.length ? 'changed' : 'same';
    }
    counts[group.status]++;
  }
  return { groups, counts, unresolved };
}

export type Reconciliation = ReturnType<typeof reconcile>;

/** 报表和预览把值与类型分开呈现，空值、文字 0、数字 0 不混淆。 */
export function valueType(cell: Cell | null) {
  return cell === null ? 'blank' : cell.dateFormat ? 'date' : typeof cell.value;
}
