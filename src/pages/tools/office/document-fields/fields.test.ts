import { describe, expect, it } from 'vitest';
import { read, utils } from 'xlsx';
import { collect } from '../../../../features/documents/source';
import { extractDocument, invoice, parseFields, readPreset, resolveCell, type Decision } from './fields';
import { locationOf, workbook } from './evidence';

const fields = parseFields(invoice)!;

/** 合成带来源位置的正文，不依赖真实发票或客户资料。 */
function fixture(lines: string[], pages?: number[]) {
  const { document, add } = collect('样本.' + (pages ? 'pdf' : 'docx'), pages ? 'pdf' : 'docx');
  lines.forEach((text, i) => add({ text, line:i + 1, page:pages?.[i] }));
  return document;
}

describe('document fields', () => {
  it('matches aliases and multiple labels without losing leading zeros, thousands or zero values', () => {
    const doc = fixture(['发票号：0008， 开票日期: 2026-01-12', '价税合计（小写）：1,200.00 备注：示例', '价税合计=0']);
    const [row] = extractDocument(doc, 0, fields, false);
    expect(row.cells.map(items => items.map(item => item.value))).toEqual([['0008'],['2026-01-12'],['1,200.00','0']]);
    expect(resolveCell(row.cells[2]).state).toBe('pending');
    expect(resolveCell(row.cells[2], row.cells[2][1]).chosen?.value).toBe('0');
  });

  it('normalizes spacing only between label characters, never within identifiers or source values', () => {
    const doc = fixture(['发 票 号 码：00 12','开 票 日期：2026 年 7 月 1 日'], [1,1]);
    const [row] = extractDocument(doc, 0, fields, true);
    expect(resolveCell(row.cells[0]).chosen?.value).toBe('00 12');
    expect(resolveCell(row.cells[1]).chosen?.value).toBe('2026 年 7 月 1 日');
    expect(parseFields('发 票 号\n发票号')).toBeNull();
  });

  it('does not copy a neighbouring value from a different page or consume the next label', () => {
    const doc = fixture(['发票号：','0009','开票日期：','价税合计: 0'], [1,2,2,2]);
    doc.emptyPages.push(3);
    const rows = extractDocument(doc, 0, fields, true);
    expect(rows).toHaveLength(3);
    expect(rows[0].cells[0]).toEqual([]);
    expect(rows[1].cells[1]).toEqual([]);
    expect(rows[2].cells.every(c => !c.length)).toBe(true);
  });

  it('needs confirmation for an adjacent Word cell, uncertain fonts or an implicit separator', () => {
    const doc = fixture(['发票号码', '', '001', '开票日期 2026-01-01']);
    const [record] = extractDocument(doc,0,fields,false);
    expect(locationOf(doc,record.cells[0][0],true)).toBe('正文段落 1 → 正文段落 3');
    expect(resolveCell(record.cells[0]).state).toBe('pending');
    expect(resolveCell(record.cells[1]).state).toBe('pending');
    expect(resolveCell(record.cells[2]).state).toBe('missing');
    const odd = fixture(['发票号:0001'], [1]);
    odd.uncertainPages.push(1);
    expect(resolveCell(extractDocument(odd,0,fields,true)[0].cells[0]).state).toBe('pending');
  });

  it('keeps repeated evidence but never overwrites conflicting values in the workbook', async () => {
    const doc = fixture(['发票号码:0001','发票号:0001','价税合计:12','价税合计:13','=1+1']);
    const batch = { docs: [doc], fields, records: extractDocument(doc,0,fields,false) };
    const decisions = new Map<string, Decision>();
    await expect(workbook(batch, decisions,true)).rejects.toThrow('unresolved');
    decisions.set('0:2',batch.records[0].cells[2][1]);
    decisions.set('0:1',{ value:'=1+1', start:4, end:4, confidence:'manual' });
    const book = read(await workbook(batch,decisions,true));
    expect(book.Sheets['提取结果'].B2.v).toBe('0001');
    expect(book.Sheets['提取结果'].D2.v).toBe('13');
    expect(book.Sheets['提取结果'].C2).toMatchObject({ t:'s', v:'=1+1' });
    expect(book.Sheets['提取结果'].C2.f).toBeUndefined();
    const evidence = utils.sheet_to_json<string[]>(book.Sheets['字段依据'],{header:1});
    expect(evidence).toHaveLength(6);
    expect(evidence.filter(r=>r[3]==='是').map(r=>r[4])).toEqual(['0001','=1+1','13']);
  });

  it('rejects duplicate labels and broken presets, and treats metacharacters as plain text', () => {
    expect(parseFields('a|b\nb')).toBeNull();
    expect(parseFields('a||b')).toBeNull();
    expect(readPreset('#desk-doc-fields-v1?fields=date,date').invalid).toBe(true);
    expect(readPreset('#desk-doc-fields-v1?fields=number,date,total').rules).toBe(invoice);
    const doc = fixture(['a12b: no','a.*b: yes']);
    expect(extractDocument(doc, 0, parseFields('a.*b')!,false)[0].cells[0].map(v=>v.value)).toEqual(['yes']);
  });
});
