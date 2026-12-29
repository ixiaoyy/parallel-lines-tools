import { caseRows } from './caseRows'
import type { CaseSelection } from '../../../../features/file-center/caseSelection'
import type { Records } from '../../../../features/file-center/records'
import { limits, MergeError, readSourceTable } from '../excel-merge/service';
import { pageSize, reconcile, ReconcileError, valueType, type Case, type Issue, type Reconciliation, type Rules, type Status, type Tables } from './reconcile';
import { displayValue, exportReport, type Lineage } from './report';

export type Filter = Status | 'all';
export type Meta = { filename: string; headers: string[]; rows: number };
// 记录集已经过本机读取器检查。保留原类型与全空行，不通过写出再读回 Excel 传递。
export type CheckSource = File | { name:string; size:number; table:Tables[number] };
export type Request = { id: number } & (
  { kind: 'read'; files: [CheckSource, CheckSource] } | { kind: 'compare'; rules: Rules } |
  { kind: 'records'; rules:Rules; origins:Lineage; selection:CaseSelection; english:boolean } |
  { kind: 'page'; filter: Filter; index: number } | { kind: 'export'; zh: boolean; origins?: Lineage }
);
const clip = (value: string) => value.length > 360 ? value.slice(0, 360) + '…' : value;

/** 只把当前页与必要的行号/字段值传到界面，全部原行和导出留在后台线程。 */
function preview(group: Case, sources: Tables, rules: Rules) {
  const [a, b] = sources;
  const raw = (table: 0 | 1, column: number) => {
    const row = group.rows[table][0];
    if (!row) return { text: '', type: 'blank', reason: undefined };
    const cell = sources[table].rows[row.index][column];
    const reason = row.notes.find(note => note.column === column)?.reason;
    return { text: clip(displayValue(cell)), type: valueType(cell), reason };
  };
  return {
    id: group.id, status: group.status, reasons: group.reasons,
    keys: rules.keys.map(pair => {
      const side = group.rows[0].length ? 0 : 1;
      return raw(side, pair[side]);
    }),
    sources: group.rows.map(rows => ({ count: rows.length, lines: rows.slice(0, 5).map(row => row.line) })),
    // 预览列出每侧前五行的具体异常位置，长列表由导出完整保留。
    notes: group.rows.flatMap((rows, side) => rows.slice(0, 5).flatMap(row =>
      row.notes.map(note => ({ side, line: row.line, label: clip(sources[side].headers[note.column]), reason: note.reason })))),
    changes: group.changes.map(([left, right], i) => ({
      // 金额口径下以实际计算的分值为准，不从可能被截短的预览文本反推。
      ...(group.amounts ? { differenceCents: group.amounts.excess[i] } : {}),
      a: raw(0, left), b: raw(1, right), aLabel: clip(a.headers[left]), bLabel: clip(b.headers[right])
    }))
  };
}

export type PreviewRow = ReturnType<typeof preview>;
export type Page = { total: number; rows: PreviewRow[] };
export type Reply = { id: number } & (
  { kind: 'loaded'; tables: [Meta, Meta] } |
  { kind: 'compared'; counts: Reconciliation['counts']; unresolved: [number, number]; page: Page } |
  { kind: 'page'; page: Page } |
  { kind: 'records'; records:Records } |
  { kind: 'export'; buffer: ArrayBuffer } |
  { kind: 'failed'; issue: Issue } |
  { kind: 'invalidFile'; issue: MergeError['issue']; detail: MergeError['detail']; side: 'A' | 'B' }
);

let tables: Tables | undefined;
let current: { result: Reconciliation; rules: Rules } | undefined;
const send = (reply: Reply, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(message: Reply, transfer: Transferable[]): void }).postMessage(reply, transfer);

function page(filter: Filter, index: number): Page {
  const { result, rules } = current!;
  const rows = filter === 'all' ? result.groups : result.groups.filter(row => row.status === filter);
  return {
    total: rows.length,
    rows: rows.slice(index * pageSize, (index + 1) * pageSize).map(group => preview(group, tables!, rules))
  };
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const { id } = data;
  let side: 'A' | 'B' = 'A';
  try {
    switch (data.kind) {
      case 'read': {
        current = tables = undefined;
        if (data.files[0].size + data.files[1].size > limits.bytes) throw new ReconcileError('size');
        const [left,right] = data.files;
        const a = 'table' in left ? left.table : await readSourceTable(left);
        side = 'B';
        const b = 'table' in right ? right.table : await readSourceTable(right);
        if (a.rows.length + b.rows.length > limits.rows ||
            a.rows.length * a.headers.length + b.rows.length * b.headers.length > limits.cells)
          throw new ReconcileError('size');
        if (!a.rows.length && !b.rows.length) throw new ReconcileError('empty');
        tables = [a, b];
        const meta = ({ filename, headers, rows }: Tables[number]) => ({ filename, headers, rows: rows.length });
        send({ id, kind: 'loaded', tables: [meta(a), meta(b)] });
        break;
      }
      case 'records': {
        if (!tables) throw new ReconcileError('unexpected');
        // 仅传回选中状态的记录，不先构造完整工作簿，也不截到首屏。
        const groups = reconcile(tables,data.rules);
        send({id,kind:'records',records:caseRows(tables,data.rules,groups,data.origins,data.selection,data.english)});
        break;
      }
      case 'compare': {
        if (!tables) throw new ReconcileError('unexpected');
        current = undefined;
        const result = reconcile(tables, data.rules);
        current = { result, rules: data.rules };
        send({ id, kind: 'compared', counts: result.counts, unresolved: result.unresolved, page: page('all', 0) });
        break;
      }
      case 'page':
        if (!current) throw new ReconcileError('unexpected');
        send({ id, kind: 'page', page: page(data.filter, data.index) });
        break;
      case 'export': {
        if (!current || !tables) throw new ReconcileError('unexpected');
        const buffer = exportReport(tables, current.rules, current.result, data.zh, data.origins);
        send({ id, kind: 'export', buffer }, [buffer]);
        break;
      }
    }
  } catch (cause) {
    if (cause instanceof MergeError) send({ id, kind: 'invalidFile', issue: cause.issue, detail: cause.detail, side });
    else send({ id, kind: 'failed', issue: cause instanceof ReconcileError ? cause.issue : 'unexpected' });
  }
};
