import { describe, expect, it } from 'vitest';
import { read, utils, write } from 'xlsx';
import { alignTables, exportWorkbook, readBatch } from './service';
import { readPreset, review } from './review';

function csv(text: string, name = 'source.csv') {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, arrayBuffer: async () => bytes.buffer };
}

function workbook() {
  const sheet = utils.aoa_to_sheet([
    ['编号', '姓名', '金额'],
    [7, 'Alice', 0],
    ['001', 'Bob', 5],
    [],
    ['001', 'Bob', 5],
    [null, 'No ID', false]
  ]);
  sheet.A2.z = '0000';
  const file = utils.book_new();
  utils.book_append_sheet(file, sheet, 'Input');
  const bytes: ArrayBuffer = write(file, { type: 'array', bookType: 'xlsx' });
  return { name: 'source.xlsx', size: bytes.byteLength, arrayBuffer: async () => bytes };
}

describe('spreadsheet review', () => {
  it('ties each row to its original row, keeps blank keys and asks about conflicting groups', async () => {
    const tables = await readBatch([
      workbook(), csv('Name,编号,金额\r\n" Anne ",0007,12\r\nBob,1,5\r\nCarol,,4')
    ]);
    const book = alignTables(tables, [tables[0].headers, ['姓名', '编号', '金额']], '来源');
    const pending = review(book, '编号', true, 'ask');
    expect(pending).toMatchObject({
      input: 7, duplicates: 2, anomalies: 2, conflicts: 1, trimmed: 1, removed: 1, needsDecision: true
    });
    expect(pending.notes.filter(note => note.reason === 'missing').map(note => note.line)).toEqual([6, 4]);
    expect(pending.notes.filter(note => note.reason === 'same').map(note => note.line)).toEqual([3, 5]);
    const last = review(book, '编号', true, 'last');
    expect(last.input).toBe(last.result.rows.length + last.removed);
    expect(last.result.rows.map(row => row[0]?.value)).toEqual(['001', undefined, '0007', '1', undefined]);
    expect(last.result.rows[2][1]?.value).toBe('Anne');
    expect(book.rows[4][1]?.value).toBe(' Anne ');
    expect(review(book, '编号', true, 'first').result.rows[0][2]?.value).toBe(0);
    expect(review(book, '编号', true, 'all').result.rows).toHaveLength(6);
    expect(review(book, '', false, 'ask').result.rows).toHaveLength(7);
  });

  it('preserves CSV quotes, embedded newlines, long identifiers and formula-like strings as literal text', async () => {
    const tables = await readBatch([csv('\uFEFFID,说明,值\r\n00001234567890123456789,"A,""B""\nC",=1+1\r\n\r\n004," x ",0')]);
    const book = alignTables(tables, [tables[0].headers], '来源');
    expect(book.origins.map(o => o.line)).toEqual([2, 5]);
    const sheet = read(exportWorkbook(book, '结果')).Sheets['结果'];
    expect(sheet.A2).toMatchObject({ t: 's', v: '00001234567890123456789' });
    expect(sheet.B2.v).toBe('A,"B"\nC');
    expect(sheet.C2).toMatchObject({ t: 's', v: '=1+1' });
    expect(sheet.C2.f).toBeUndefined();
    expect(sheet.B3.v).toBe(' x ');
  });

  it('flags uncomputed formulas and cell errors without silently deduplicating them', async () => {
    const sheet = utils.aoa_to_sheet([['ID', 'value'], ['a', 1], ['a', 2], ['a', 3]]);
    sheet.B2 = { t: 'n', f: '1+1' };
    sheet.B3 = { t: 'e', v: 7 };
    const file = utils.book_new();
    utils.book_append_sheet(file, sheet, 'Data');
    const bytes: ArrayBuffer = write(file, { type: 'array', bookType: 'xlsx' });
    const tables = await readBatch([{ name: 'bad.xlsx', size: bytes.byteLength, arrayBuffer: async () => bytes }]);
    const report = review(alignTables(tables, [tables[0].headers], 'source'), 'ID', false, 'first');
    expect(report.anomalies).toBe(2);
    expect(report.result.rows).toHaveLength(3);
    expect(report.notes.map(n => n.reason)).toEqual(['formula', 'cellError']);
  });

  it('highlights equal-looking text versus numbers and excludes the key and source from conflicts', async () => {
    const tables = await readBatch([workbook(), csv('姓名,编号,金额\nAlice,0007,0')]);
    const book = alignTables(tables, tables.map(t => t.headers), '来源');
    const report = review(book, '编号', false, 'ask');
    expect(report.notes.find(n => n.reason === 'conflict')?.differences).toEqual(new Set([2]));
  });

  it('prevents two columns in one file overwriting each other', async () => {
    const tables = await readBatch([workbook()]);
    expect(() => alignTables(tables, [['编号', '编号', '金额']], '来源')).toThrow('duplicateHeader');
  });

  it.each([
    ['A,B\n1,"x', 'csvSyntax'], ['A,B\n"X"z,2', 'csvSyntax'], ['A,B\n1', 'csvWidth'],
    ['A,A\n1,2','duplicateHeader'], ['A,B\n1,2,3', 'csvWidth'],
    ['A\n' + 'x'.repeat(32768), 'csvLength']
  ])('rejects unsafe CSV structure (case %#)', async (text, issue) => {
    await expect(readBatch([csv(text)])).rejects.toMatchObject({ issue });
  });

  it('requires confirmation for unknown, duplicated or missing preset fields', () => {
    expect(readPreset('')).toMatchObject({ key: '', desk: false });
    expect(readPreset('#desk-sheet-v1?key=phone&trim=1')).toMatchObject({ key: '手机号', trim: true });
    for (const raw of ['key=name&key=id', 'key=other&trim=0', 'key=id&trim=1&x=1', 'key=id&trim=2']) {
      expect(readPreset('#desk-sheet-v1?' + raw)).toMatchObject({ key: null, invalid: true });
    }
  });
});
