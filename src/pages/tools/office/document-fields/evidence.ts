import type { DocumentText } from '../../../../features/documents/source';
import { citation, warnings } from '../../../../features/documents/references';
import { resolveCell, type Candidate, type Decision, type Extraction, type State } from './fields';

export const states: Record<State, [string, string]> = {
  found: ['已提取','Extracted'], missing: ['未找到','Missing'], pending: ['待核对','Review'],
  confirmed: ['已确认','Confirmed'], manual: ['原文补选','Selected text'], skipped: ['明确留空','Skipped']
};

/** 范围跨两个相邻文字单元时同时标出标签和值的位置。 */
export function locationOf(doc: DocumentText, item: Candidate, zh: boolean) {
  const start = citation(doc, doc.blocks[item.start], zh);
  return item.start === item.end ? start : start + ' → ' + citation(doc, doc.blocks[item.end], zh);
}

/** 报告保留定位和命中前后的原文摘录，不拼入整份文档，也不把省略的上下文当作完整原句。 */
export function excerpt(doc: DocumentText, item: Candidate) {
  const text = doc.blocks[item.end].text;
  // 自动提取使用本次实际命中位置。手工补选只指定段落和原句，沿用段内首次匹配。
  const offset = item.offset ?? Math.max(0, text.indexOf(item.value));
  const begin = Math.max(offset - 60, 0);
  const end = offset + Math.min(item.value.length, 240) + 60;
  const label = item.start === item.end ? '' : doc.blocks[item.start].text.slice(-60) + '\n';
  return label + (begin ? '…' : '') + text.slice(begin, end) + (end < text.length ? '…' : '');
}

/** 文件名相同仍能用顺序号区分。PDF 按页时空页也占一行。 */
export function recordName(batch: Extraction, i: number, zh: boolean) {
  const row = batch.records[i];
  const name = (row.document + 1) + '. ' + batch.docs[row.document].name;
  return row.page ? name + (zh ? ' · 第 ' + row.page + ' 页' : ' · Page ' + row.page) : name;
}

/** 导出完整表格、所有候选（含未采用项）和阅读限制。只写字符串，不执行文档内的公式。 */
export async function workbook(batch: Extraction, decisions: Map<string, Decision>, zh: boolean) {
  const { utils, write } = await import('xlsx');
  const result = utils.book_new();
  const msg = (cn: string, en: string) => zh ? cn : en;
  const columns = batch.fields.map(field => field.name);
  const prefix = msg('来源文件及范围', 'Source and scope');
  let source = prefix;
  for (let i = 2; columns.includes(source); i++) source = prefix + ' (' + i + ')';
  const values: string[][] = [[source, ...columns]];
  const basis: string[][] = [zh ? ['来源文件及范围','字段','状态','是否采用','候选值','原文位置','原文摘录'] :
    ['Source and scope','Field','Status','Used','Candidate','Location','Excerpt']];
  const notes = [[source, msg('读取提示', 'Reading notes')]];
  batch.records.forEach((row, i) => {
    const doc = batch.docs[row.document];
    const name = recordName(batch, i, zh);
    const output = [name];
    row.cells.forEach((candidates, j) => {
      const { state, chosen } = resolveCell(candidates, decisions.get(i + ':' + j));
      if (state === 'pending') throw new Error('unresolved');
      output.push(chosen?.value ?? '');
      const fields = [name, columns[j], states[state][zh ? 0 : 1]];
      const evidence = chosen?.confidence === 'manual' ? [...candidates, chosen] : candidates;
      if (!evidence.length) basis.push([...fields, msg('否', 'No'), '', '', '']);
      for (const item of evidence) {
        basis.push([...fields, chosen === item ? msg('是', 'Yes') : msg('否', 'No'), item.value,
          locationOf(doc, item, zh), excerpt(doc, item)]);
      }
    });
    values.push(output);
  });
  batch.docs.forEach((doc, i) => {
    const name = (i + 1) + '. ' + doc.name;
    notes.push([name, msg('只读取正文文字，不含图片、印章及 Word 页眉页脚。', 'Body text only; no images, stamps or Word headers/footers.')]);
    warnings(doc, zh).forEach(warning => notes.push([name, warning]));
  });
  const append = (name: string, rows: string[][], widths: number[]) => {
    const sheet = utils.aoa_to_sheet(rows);
    sheet['!cols'] = widths.map(wch => ({ wch }));
    utils.book_append_sheet(result, sheet, name);
  };
  append(msg('提取结果', 'Results'), values, [38, ...columns.map(() => 25)]);
  append(msg('字段依据', 'Evidence'), basis, [38, 18, 16, 14, 28, 36, 70]);
  append(msg('读取提示', 'Reading notes'), notes, [38, 72]);
  const bytes: ArrayBuffer = write(result, { type: 'array', bookType: 'xlsx', compression: true });
  return bytes;
}
