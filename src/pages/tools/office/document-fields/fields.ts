import type { Block, DocumentText } from '../../../../features/documents/source';

const presets = {
  number: '发票号码|发票号|电子发票号码',
  date: '开票日期|发票日期',
  total: '价税合计|价税合计（小写）|价税合计(小写)|含税金额|小写金额',
  amount: '金额|发票金额|合计金额',
  purchaser: '购买方名称|购方名称',
  seller: '销售方名称|销方名称',
  contract: '合同编号|合同号|协议编号',
  partyA: '甲方|甲方名称',
  partyB: '乙方|乙方名称',
  price: '合同金额|合同总价|合同总金额',
  signed: '签订日期|签署日期',
  order: '订单号|订单编号|orderId|order_no',
  name: '姓名',
  phone: '手机号|手机号码'
};
export const invoice = [presets.number, presets.date, presets.total].join('\n');
export const agreement = [presets.contract, presets.partyA, presets.partyB, presets.price, presets.signed].join('\n');
const knownLabels = new Set([...Object.values(presets).flatMap(names => names.split('|')), '备注', '说明']);

export interface Field { name: string; labels: string[] }
export interface Candidate {
  value: string;
  start: number;
  end: number;
  /** 标签命中值在原段内的起点，避免同段相同文字定位到别处。 */
  offset?: number;
  confidence: 'direct' | 'nearby' | 'loose' | 'manual';
}
export interface RecordUnit {
  document: number;
  page?: number;
  cells: Candidate[][];
}
export interface Extraction {
  docs: DocumentText[];
  fields: Field[];
  records: RecordUnit[];
}
export type Decision = Candidate | 'skip';
export type State = 'found' | 'missing' | 'pending' | 'confirmed' | 'manual' | 'skipped';

/** 预填只接受登记的字段代号；不认识的规则整组拒绝，不用默认发票模板代替。 */
export function readPreset(hash: string) {
  if (!hash.startsWith('#desk-doc-fields-')) return { rules: '', desk: false, invalid: false };
  const prefix = '#desk-doc-fields-v1?fields=';
  const keys = hash.startsWith(prefix) && hash.length <= 240 ? hash.slice(prefix.length).split(',') : [];
  if (keys.length === 1 && keys[0] === 'manual') return { rules: '', desk: true, invalid: false };
  if (!keys.length || keys.length > 12 || new Set(keys).size !== keys.length ||
      keys.some(key => !Object.hasOwn(presets, key))) return { rules: '', desk: false, invalid: true };
  return { rules: keys.map(key => presets[key as keyof typeof presets]).join('\n'), desk: true, invalid: false };
}

/** PDF 字体可能把相邻汉字拆开。只归一化标签汉字间的横向空白，不改字段值。 */
function compactLabel(label: string) {
  return label.replace(/(\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '$1');
}

/** 每行的第一个标签为列名。别名按字面量匹配，不允许一个标签同时写入两列。 */
export function parseFields(input: string): Field[] | null {
  const lines = input.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > 12) return null;
  const seen = new Set<string>();
  const fields: Field[] = [];
  for (const line of lines) {
    const labels = line.split('|').map(s => s.trim());
    if (labels.length > 8) return null;
    for (const label of labels) {
      const key = compactLabel(label);
      if (seen.has(key) || !label || label.length > 40 || /[:：=;\t]/.test(label)) return null;
      seen.add(key);
    }
    fields.push({ name: labels[0], labels });
  }
  return fields;
}

/** 引号内的标签和分号属于原值。仅遮盖用于找边界的副本，保留 UTF-16 下标和原文。 */
function labelView(text: string, labels: ReadonlyMap<string, number>) {
  const parts: string[] = [];
  let cursor = 0;
  for (let i = 0; i < text.length; i++) {
    const close = text[i] === '"' ? '"' : text[i] === '“' ? '”' : text[i] === '「' ? '」' : '';
    if (!close) continue;
    const start = i;
    for (i++; i < text.length && text[i] !== close && text[i] !== '\n'; i++) {
      if (text[i] === '\\' && (text[i + 1] === close || text[i + 1] === '\\')) i++;
    }
    const closed = text[i] === close;
    const end = closed ? i + 1 : i;
    // 用户明确填写带引号的自定义标签时仍按字面查找。未闭合引号保留开头，标记本候选待核对。
    if (closed && end - start <= 40 && labels.has(compactLabel(text.slice(start, end)))) continue;
    const from = closed ? start : start + 1;
    parts.push(text.slice(cursor, from), '\uFFFC'.repeat(end - from));
    cursor = end;
  }
  return parts.length ? parts.join('') + text.slice(cursor) : text;
}

/** 仅在同一页内为独立标签寻找紧邻的下一段。此类结果不能自动采用。 */
function nearby(blocks: Block[], i: number, pattern: RegExp) {
  const next = blocks[i + 1];
  if (!next || next.page !== blocks[i].page) return '';
  pattern.lastIndex = 0;
  if (pattern.test(next.text) || /^[^,，;；\n:：=]{1,24}[:：=]/.test(next.text)) return '';
  return next.text.trim();
}

/** 每份或每页分别收集证据。保留千位分隔符和名称内空格，其他标签不能被吞成字段值。 */
export function extractDocument(doc: DocumentText, document: number, fields: Field[], perPage: boolean): RecordUnit[] {
  const labels = new Map<string, number>();
  fields.forEach((field, index) => field.labels.forEach(label => labels.set(compactLabel(label), index)));
  const terms = [...labels.keys()].sort((a, b) => b.length - a.length)
    .map(label => label.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')
      .replace(/(\p{Script=Han})(?=\p{Script=Han})/gu, '$1[ \\t]*'));
  const pattern = new RegExp('(?:^|[\\s,，;；|。])(' + terms.join('|') + ')(?=[:：=为是\\s]|$)', 'g');
  const byPage = perPage && doc.format === 'pdf';
  const lastPage = Math.max(doc.blocks.at(-1)?.page ?? 1, ...doc.emptyPages);
  const records: RecordUnit[] = Array.from({ length: byPage ? lastPage : 1 }, (_, index) => ({
    document, page: byPage ? index + 1 : undefined, cells: fields.map(() => [])
  }));
  let found = 0;
  doc.blocks.forEach((block, i) => {
    const record = records[byPage ? block.page! - 1 : 0];
    pattern.lastIndex = 0;
    const view = labelView(block.text, labels);
    const hits = [...view.matchAll(pattern)];
    hits.forEach((hit, n) => {
      const start = hit.index! + hit[0].length;
      const rest = view.slice(start, hits[n + 1]?.index);
      const content = rest.replace(/^\s*[:：=为是]?\s*/, '');
      const offset = start + rest.length - content.length;
      const direct = /^\s*[:：=]/.test(rest);
      // 只在明确的新标签前切开，不把「1,200.00 备注：」中的千位逗号当作标签边界。
      let span = content.split(/[;；\n]|[\s,，|][\p{L}_][\p{L}\p{N}_()（）-]{0,19}[:：=]/u, 1)[0].trimEnd();
      // 已登记的相邻标签不能当值。未知的「AB=007」也可能是原编号，保留原文供核对。
      const adjacent = /^([\p{L}_][\p{L}\p{N}_()（）-]{0,39})[ \t]*[:：=](?!\/\/)/u.exec(span);
      if (adjacent && knownLabels.has(adjacent[1])) return;
      if (hits[n + 1]) span = span.replace(/[,，|]$/, '').trimEnd();
      let value = block.text.slice(offset, offset + span.length);
      let end = i;
      // 只有真正独立的空标签才能向下寻找；同段已有其他字段时不能借用下段。
      if (!content && !hits[n + 1]) {
        value = nearby(doc.blocks, i, pattern);
        end++;
      }
      if (!value) return;
      if (++found > 10000 || value.length > 32767) throw new Error('fieldLimit');
      record.cells[labels.get(compactLabel(hit[1]))!].push({
        value, start: i, end, offset: end === i ? offset : doc.blocks[end].text.indexOf(value),
        confidence: end !== i ? 'nearby' :
          direct && !adjacent && !/["“「]/.test(span) &&
            !doc.uncertainPages.includes(block.page ?? 0) ? 'direct' : 'loose'
      });
    });
  });
  return records;
}

/** 不同候选值或仅有弱证据时必须人工选择；零、编号和字符串均按原文保留。 */
export function resolveCell(candidates: Candidate[], decision?: Decision): { state: State; chosen?: Candidate } {
  if (decision === 'skip') return { state: 'skipped' };
  if (decision) return { state: decision.confidence === 'manual' ? 'manual' : 'confirmed', chosen: decision };
  if (!candidates.length) return { state: 'missing' };
  const direct = candidates.find(c => c.confidence === 'direct');
  if (!direct || candidates.some(c => c.value !== direct.value)) return { state: 'pending' };
  return { state: 'found', chosen: direct };
}
