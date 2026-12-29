import type { CaseSelection } from './caseSelection'
import { limits } from '../../pages/tools/office/excel-merge/table';
import { amountText, toleranceCents, type Pair, type Rules } from '../../pages/tools/office/sheet-reconcile/reconcile';
import type { CheckSource, PreviewRow, Reply, Request } from '../../pages/tools/office/sheet-reconcile/reconcile.worker';
import { reasonLabel } from '../../pages/tools/office/sheet-reconcile/wording';
import type { Lineage } from '../../pages/tools/office/sheet-reconcile/report';

type Headers = [string[], string[]];
export type SheetInspection = { files: [CheckSource, CheckSource]; rules: Rules; origins: Lineage };
type Failure = 'missing_column' | 'duplicate_column' | 'invalid_rules' | 'file_count' | 'file_size' |
  'too_large' | 'empty' | 'invalid_file' | 'report_size' | 'timeout' | 'worker_failed';
type Command = { [K in Request['kind']]: Omit<Extract<Request, {kind: K}>, 'id'> }[Request['kind']];
type Ask = (command: Command) => Promise<Reply>;

/** 区分列映射与原表异常；原列名仅供本机定位，不放入异常消息。 */
export class SheetCheckError extends Error {
  constructor(readonly code: Failure, readonly side?: 'A' | 'B', readonly column?: string,
    readonly invalidFile?: Extract<Reply, { kind:'invalidFile' }>) {
    super(code);
  }
}

/** 只按对应侧的实际表头精确映射。关联键和对照字段不能重复占用同一列。 */
function mapRules(value: unknown, headers: Headers): Rules {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== ('tolerance' in value ? 5 : 4) ||
      !('keys' in value) || !('values' in value) || !('trimKeys' in value) || !('literal' in value) ||
      typeof value.trimKeys !== 'boolean' || typeof value.literal !== 'boolean') {
    throw new SheetCheckError('invalid_rules');
  }
  // 传入但不合规的阈值不能降级成普通核对，字符串 "0" 也要求两侧都是有效金额。
  let tolerance: string | undefined;
  if ('tolerance' in value) {
    if (typeof value.tolerance !== 'string' || toleranceCents(value.tolerance) === null)
      throw new SheetCheckError('invalid_rules');
    tolerance = value.tolerance;
  }
  const used = [new Set<number>(), new Set<number>()];
  function column(name: unknown, side: 0 | 1) {
    if (typeof name !== 'string' || !name.trim()) throw new SheetCheckError('invalid_rules');
    const index = headers[side].indexOf(name);
    const label = side === 0 ? 'A' : 'B';
    if (index < 0) throw new SheetCheckError('missing_column', label, name);
    if (used[side].has(index)) throw new SheetCheckError('duplicate_column', label, name);
    used[side].add(index);
    return index;
  }
  function pairs(list: unknown, max: number): Pair[] {
    if (!Array.isArray(list) || !list.length || list.length > max) throw new SheetCheckError('invalid_rules');
    return Array.from(list, (pair): Pair => {
      if (!Array.isArray(pair) || pair.length !== 2) throw new SheetCheckError('invalid_rules');
      return [column(pair[0], 0), column(pair[1], 1)];
    });
  }
  // 用户要求核对其余同名列时，每次按实际表头重新求交集，两侧已占用的键都必须排除。
  const keys = pairs(value.keys, 3);
  const values = value.values === 'common' ? headers[0].flatMap((name, i) => {
    const j = headers[1].indexOf(name);
    return j < 0 || used[0].has(i) || used[1].has(j) ? [] : [[i, j] as Pair];
  }) : pairs(value.values, limits.columns - 1);
  if (!values.length) throw new SheetCheckError('missing_column');
  return { keys, values,
    ...(tolerance !== undefined ? { tolerance } : {}),
    trimKeys: value.trimKeys, literal: value.literal };
}

/** 使用原两表核对 Worker，表头、预览和下载都基于同一次读取。取消或失败不交付部分结果。 */
async function readPair<T>(files: CheckSource[], signal: AbortSignal,
  consume: (headers: Headers, ask: Ask) => Promise<T>): Promise<T> {
  const cancelled = () => new DOMException('sheet_cancelled', 'AbortError');
  if (signal.aborted) throw cancelled();
  if (files.length !== 2) throw new SheetCheckError('file_count');
  if (files[0].size + files[1].size > limits.bytes) throw new SheetCheckError('file_size');
  let worker: Worker;
  try {
    worker = new Worker(new URL('../../pages/tools/office/sheet-reconcile/reconcile.worker.ts', import.meta.url), { type: 'module' });
  } catch { throw new SheetCheckError('worker_failed'); }
  const deadline = Date.now() + 90_000;
  let sequence = 0;
  const ask: Ask = async command => {
    if (signal.aborted) throw cancelled();
    const id = ++sequence;
    // 整批共用时限，获取各类示例时不重新计时。
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SheetCheckError('timeout');
    return new Promise<Reply>((resolve, reject) => {
      const abort = () => finish(cancelled());
      const timer = window.setTimeout(() => finish(new SheetCheckError('timeout')), remaining);
      function finish(result: Reply | Error) {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        if (result instanceof Error) reject(result);
        else resolve(result);
      }
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = worker.onmessageerror = () => finish(new SheetCheckError('worker_failed'));
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.id !== id) return;
        if (data.kind === 'invalidFile') {
          finish(new SheetCheckError(data.issue === 'tooLarge' ? 'too_large' : 'invalid_file', data.side, undefined, data));
        } else if (data.kind === 'failed') {
          const code = { mapping: 'invalid_rules', size: 'too_large', empty: 'empty',
            reportSize: 'report_size', unexpected: 'worker_failed' } as const;
          finish(new SheetCheckError(code[data.issue]));
        } else finish(data);
      };
      try { worker.postMessage({ ...command, id }); }
      catch { finish(new SheetCheckError('worker_failed')); }
    });
  };
  try {
    const read = await ask({ kind: 'read', files: [files[0], files[1]] });
    if (read.kind !== 'loaded') throw new SheetCheckError('worker_failed');
    return await consume([read.tables[0].headers, read.tables[1].headers], ask);
  } finally { worker.terminate(); }
}

/** 仅返回 A、B 两表列名用于澄清；不从样例行猜测字段关系。 */
export async function sheetHeaders(files: File[], signal: AbortSignal): Promise<Headers> {
  return readPair(files, signal, async headers => headers);
}

/** 对话预览只取每类问题的一组，明细中的原文、类型和行号由原报告完整保留。 */
function describe(row: PreviewRow, rules: Rules, headers: Headers, names: string[], origins: Lineage) {
  const short = (text: string) => text.length > 48 ? text.slice(0, 48) + '…' : text;
  const cell = (item: PreviewRow['keys'][number], showType = false) => {
    if (item.reason) return reasonLabel[item.reason][0];
    const type: Record<string, string> = { string: '文本', number: '数字', boolean: '布尔', date: '日期' };
    return item.type === 'blank' ? '空值' : short(item.text) + (showType ? '（' + type[item.type] + '）' : '');
  };
  // 有中间结果时，预览直接标原件位置。完整对应关系由报告保留，预览仍只显示首批行。
  const location = (side: number, line: number) => {
    const items = origins[side]?.[line - 2];
    return items?.length ? items[0] + (items.length > 1 ? '等 ' + items.length + ' 处' : '')
      : names[side] + ' 第 ' + line + ' 行';
  };
  const lines = row.sources.map(({ count, lines }, side) =>
    (origins[side] ? lines.map(line => location(side, line)).join('、') : names[side] + ' 第 ' + lines.join('、') + ' 行') +
    (count > lines.length ? '等共 ' + count + ' 行' : ''));
  const side = row.sources[0].count ? 0 : 1;
  const keys = row.keys.map((value, i) => short(headers[side][rules.keys[i][side]]) + ' ' + cell(value));
  const label = keys.join('、') + '：';
  const change = row.changes[0];
  if (change) {
    const types = change.a.type !== change.b.type || change.a.text === change.b.text;
    return label + lines[0] + '的' + short(change.aLabel) + '为 ' + cell(change.a, types) +
      '，' + lines[1] + '的' + short(change.bLabel) + '为 ' + cell(change.b, types) +
      (change.differenceCents !== undefined ? '，绝对差 ' + amountText(change.differenceCents) + '，超过阈值 ' + rules.tolerance : '') +
      (row.changes.length > 1 ? '，另有 ' + (row.changes.length - 1) + ' 列不同' : '') + '。';
  }
  if (row.status === 'onlyA' || row.status === 'onlyB') return label + '只在' + lines[side] + '找到。';
  const locations = lines.filter((_, i) => row.sources[i].count);
  const reasons = row.reasons.map(reason => reasonLabel[reason][0]);
  const note = row.notes[0];
  if (note) reasons.push(location(note.side, note.line) + ' ' + short(note.label));
  return label + [...locations, ...reasons].join('，') + '。';
}

/** 将选中的核对组作为记录交回本地执行链，映射、精度、大小与完整报告使用相同校验。 */
export async function checkedRecords(files:CheckSource[],rules:unknown,signal:AbortSignal,origins:Lineage,
  selection:CaseSelection,english=false) {
  return readPair(files,signal,async (headers,ask)=>{
    const reply=await ask({kind:'records',rules:mapRules(rules,headers),selection,origins,english});
    if (reply.kind!=='records') throw new SheetCheckError('worker_failed');
    return reply.records;
  });
}

/** 在本机按确认的字段和可选金额阈值核对；中间表可携带原件来源，完整导出后才返回摘要。 */
export async function checkSheets(files: CheckSource[], rules: unknown, signal: AbortSignal, origins: Lineage = [],
  inspect?: (value: SheetInspection) => void, english = false) {
  return readPair(files, signal, async (headers, ask) => {
    const mapped = mapRules(rules, headers);
    const result = await ask({ kind: 'compare', rules: mapped });
    if (result.kind !== 'compared') throw new SheetCheckError('worker_failed');
    // 只在本机对话中留存此次实际输入和列位；导出超限时仍可逐页查看，不传给跨窗调用方。
    inspect?.({ files: [files[0], files[1]], rules: mapped, origins });
    const { same, changed, onlyA, onlyB, review } = result.counts;
    const names = files.map((file, i) => files[0].name === files[1].name ? '第 ' + (i + 1) + ' 份文件' : '《' + file.name + '》');
    const field = ([a, b]: Pair) => headers[0][a] === headers[1][b] ? headers[0][a]
      : headers[0][a] + ' / ' + headers[1][b];
    const fields = mapped.values.map(field);
    const compared = fields.length > 2 ? fields[0] + '等 ' + fields.length + ' 列' : fields.join('、');
    const issues = [
      changed && changed + ' 组的' + compared + '存在差异',
      onlyA + onlyB && (onlyA + onlyB) + ' 组只在一份文件中出现',
      review && review + ' 组待复核'
    ].filter(Boolean);
    const summary = english ? [
      mapped.tolerance !== undefined ? same + ' within tolerance (' + mapped.tolerance + '), ' + changed + ' above' :
        same + ' matched, ' + changed + ' different',
      onlyA + ' only in A', onlyB + ' only in B', review + ' to review'
    ].join(', ') + '.' : (mapped.tolerance !== undefined
      ? [changed ? changed + ' 组的' + compared + '相差超过 ' + mapped.tolerance : '没有' + compared + '差额超过 ' + mapped.tolerance + ' 的记录',
        same && same + ' 组在允许范围内', onlyA && onlyA + ' 组仅在' + names[0] + '中出现',
        onlyB && onlyB + ' 组仅在' + names[1] + '中出现', review && review + ' 组待复核'].filter(Boolean).join('，') + '。'
      : issues.length ? issues.join('，') + '。' + (same ? '另有 ' + same + ' 组一致。' : '')
        : '共 ' + same + ' 组记录，' + compared + '全部一致。') +
      (result.unresolved.some(Boolean) ? '有记录无法确定对应关系，详见待复核原行。' : '');
    const details: string[] = [];
    for (const filter of ['changed', 'onlyA', 'onlyB', 'review'] as const) {
      if (english || !result.counts[filter]) continue;
      // 首页可能全部一致，不能因此漏掉后页的差异或待复核项。
      let row = result.page.rows.find(item => item.status === filter);
      if (!row) {
        const page = await ask({ kind: 'page', filter, index: 0 });
        if (page.kind !== 'page' || !page.page.rows.length) throw new SheetCheckError('worker_failed');
        row = page.page.rows[0];
      }
      details.push(describe(row, mapped, headers, names, origins));
    }
    const output = await ask({ kind: 'export', zh: !english, ...(origins.some(Boolean) ? { origins } : {}) });
    if (output.kind !== 'export' || !output.buffer.byteLength) throw new SheetCheckError('worker_failed');
    const label = fields[0].replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 32);
    const file = new File([output.buffer], english ? 'reconciliation-report.xlsx' : label + (fields.length > 1 ? '等' : '') + '核对明细.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    return { file, summary, details };
  });
}
