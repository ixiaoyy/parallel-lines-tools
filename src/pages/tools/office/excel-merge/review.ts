import type { Origin, Row } from './table';
import type { MergedWorkbook } from './service';

export type Policy = 'ask' | 'first' | 'last' | 'all';
type Reason = NonNullable<Origin['issue']> | 'missing' | 'same' | 'conflict';
export interface Note {
  line: number;
  retainedIndex?: number;
  reason: Reason;
  differences?: Set<number>;
  removed: boolean;
  row: Row;
}

/** 仅处理业务数据列，不改文件名、不改原件；未指定去重列时保留每一行。 */
export function review(
  book: MergedWorkbook & { origins: Origin[] },
  key: string,
  trim: boolean,
  policy: Policy
) {
  const keyIndex = book.headers.slice(0, -1).indexOf(key);
  let trimmed = 0;
  const rows = trim ? book.rows.map(row => row.map((cell, i) => {
    if (i === row.length - 1 || typeof cell?.value !== 'string') return cell;
    const value = cell.value.trim();
    if (value === cell.value) return cell;
    trimmed++;
    return value ? { value } : null;
  })) : book.rows;

  const groups = new Map<string, number[]>();
  const removed = new Set<number>();
  const notes: Note[] = [];
  let anomalies = 0;
  let conflicts = 0;
  let duplicates = 0;
  rows.forEach((row, index) => {
    const { line, issue } = book.origins[index];
    const cell = row[keyIndex];
    // 空键、错误值和无缓存公式不参与折叠，防止一组未知身份被误当成同一个人。
    if (issue || (keyIndex >= 0 && (!cell || !String(cell.value).trim()))) {
      notes.push({ line, reason: issue ?? 'missing', removed: false, row });
      anomalies++;
      return;
    }
    if (!cell) return;
    // 文本编号与同字面数字可跨格式匹配，绝不将 001 转为 1；日期使用真实序列值。
    const id = (cell.dateFormat ? 'date:' : 'value:') + String(cell.value);
    const group = groups.get(id);
    if (group) group.push(index);
    else groups.set(id, [index]);
  });

  // 同一键全部一致时只留首行。冲突组在选择策略之前完整展示，不能下载未确认的结果。
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    duplicates += indices.length - 1;
    // 记录整组差异列，避免 Excel 的数字 0 与 CSV 的文字 0 看起来完全相同而无法判断。
    const first = rows[indices[0]];
    const differences = new Set<number>();
    for (const index of indices.slice(1)) {
      const row = rows[index];
      for (let c = 0; c < first.length - 1; c++) {
        if (c !== keyIndex && (row[c]?.value !== first[c]?.value ||
            row[c]?.dateFormat !== first[c]?.dateFormat)) differences.add(c);
      }
    }
    const conflict = differences.size > 0;
    if (conflict) conflicts++;
    const keep = conflict && policy === 'last' ? indices[indices.length - 1] : indices[0];
    const collapse = !conflict || policy === 'first' || policy === 'last';
    for (const i of indices) {
      if (collapse && i !== keep) removed.add(i);
      notes.push({
        reason: conflict ? 'conflict' : 'same', differences,
        line: book.origins[i].line,
        row: rows[i],
        removed: removed.has(i),
        // 记录被折叠行实际归属的结果行，后续筛选不能带出其他组的明细。
        ...(removed.has(i) ? { retainedIndex: keep } : {})
      });
    }
  }
  return {
    input: rows.length, removed: removed.size, trimmed, duplicates, anomalies, conflicts, notes,
    needsDecision: conflicts > 0 && policy === 'ask',
    // 与保留行同步筛选，避免移出重复记录后用数组下标猜测来源行。
    origins: book.origins.filter((_, i) => !removed.has(i)),
    result: {
      headers: book.headers,
      rows: rows.filter((_, i) => !removed.has(i)),
      formulasWithoutValue: book.formulasWithoutValue
    }
  };
}

// 工作台只传允许的字段代号，不把原始指令、文件名或任意列名带入链接。
const knownKeys = {
  phone: '手机号', mobile: '手机号码', email: '邮箱', id: '编号',
  employee: '工号', student: '学号', name: '姓名', order: '订单号'
};

/** null 表示必须人工选键，空串明确表示不去重。无效预填亦须主动确认。 */
export function readPreset(hash: string) {
  if (!hash.startsWith('#desk-sheet-')) return { desk: false, key: '', trim: false, invalid: false };
  const invalid = { desk: true, key: null, trim: false, invalid: true };
  if (!hash.startsWith('#desk-sheet-v1?') || hash.length > 96) return invalid;
  const params = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
  const key = params.get('key');
  const trim = params.get('trim');
  if ([...params].length !== 2 || !key || (trim !== '0' && trim !== '1')) return invalid;
  if (key !== 'none' && key !== 'manual' && !Object.hasOwn(knownKeys, key)) return invalid;
  return {
    desk: true, invalid: false, trim: trim === '1',
    key: key === 'none' ? '' : key === 'manual' ? null : knownKeys[key as keyof typeof knownKeys]
  };
}
