import { describe, expect, it } from 'vitest';
import { read, utils, write } from 'xlsx';
import { readSourceTable } from '../excel-merge/service';
import { reconcile, validRules, type Rules } from './reconcile';
import { exportReport } from './report';

const input = (name: string, array: ArrayBuffer) => ({
  name, size: array.byteLength, arrayBuffer: async () => array
});

const csv = (text: string) => readSourceTable(input('batch.csv', new TextEncoder().encode(text).buffer as ArrayBuffer));

function excel(rows: unknown[][], extra?: (sheet: ReturnType<typeof utils.aoa_to_sheet>) => void) {
  const book = utils.book_new();
  const sheet = utils.aoa_to_sheet(rows);
  extra?.(sheet);
  utils.book_append_sheet(book, sheet, 'First');
  utils.book_append_sheet(book, utils.aoa_to_sheet([['Not compared'], ['hidden second sheet']]), 'Second');
  return readSourceTable(input('batch.xlsx', write(book, { type: 'array', bookType: 'xlsx' })));
}

const rules: Rules = { keys: [[0, 0]], values: [[1, 1]], trimKeys: false, literal: false };

describe('two-table reconciliation', () => {
  it('keeps zero-padded identifiers and reports type changes, duplicates and unusable keys without guessing', async () => {
    const a = await csv('id,Label\n001,used\n1,0\n2,name\n2,again\n,orphan\n3,"next\nline"\n4,=1+1\n');
    const b = await excel([['key','Value'], [1,0], [2,'name'], [3,'next\nline'], [5,'only B'], [6,'match']], sheet => {
      sheet.A6.z = '000';
    });
    const result = reconcile([a, b], rules);
    expect(result.counts).toEqual({ same: 1, changed: 1, onlyA: 2, onlyB: 2, review: 2 });
    expect(result.unresolved).toEqual([1, 0]);
    expect(result.groups.find(group => group.reasons.includes('duplicate'))?.rows.map(rows => rows.map(row => row.line)))
      .toEqual([[4, 5], [3]]);
    expect(result.groups.find(group => group.status === 'same')?.rows[0][0].line).toBe(7);
    expect(reconcile([a, b], { ...rules, literal: true }).counts).toMatchObject({ same: 2, changed: 0 });
    const book = read(exportReport([a, b], rules, result, true), { type: 'array' });
    expect(book.SheetNames).toEqual(['核对概览','逐组核对','字段差异','A 待核对原行','B 待核对原行']);
    expect(utils.sheet_to_json(book.Sheets['字段差异'], { header: 1 })[1]).toEqual(
      [2, 3, 2, 'Label', '0', 'string', 'Value', '0', 'number']
    );
    const sheet = book.Sheets['A 待核对原行'];
    expect(sheet.H6).toMatchObject({ t: 's', v: '=1+1' });
    expect(sheet.H6.f).toBeUndefined();
    expect(sheet.G2.v).toBe('001');
  });

  it('does not credit cached or uncached formulas, but ignores problems in unmapped columns', async () => {
    const a = await excel([['ID','Amount','Note'], ['a',0,1], ['b',0,1], ['c',0,1], ['d',0,1], ['e',0,1]], sheet => {
      sheet.B2 = { t: 'n', v: 0, f: '1-1' };
      sheet.B3 = { t: 'n', f: 'SUM(B2)' };
      sheet.B4 = { t: 'e', v: 7 };
      sheet.C5 = { t: 'e', v: 7 };
      sheet.A6 = { t: 'n', f: '1-1' };
    });
    const b = await excel([['ID','Amount'], ['a',0], ['b',0], ['c',0], ['d',0], ['e',0]]);
    const result = reconcile([a, b], rules);
    expect(result.counts).toEqual({ same: 1, changed: 0, onlyA: 0, onlyB: 1, review: 4 });
    expect(result.unresolved).toEqual([1, 0]);
    expect(result.groups.filter(row => row.reasons.includes('formula')).map(row => row.rows[0][0].line)).toEqual([2, 3, 6]);
    expect(result.groups.find(row => row.reasons.includes('cellError'))?.rows.map(rows => rows[0].line)).toEqual([4, 4]);
  });

  it('compares compound keys structurally, tracks trim collisions, and never accepts a partially mapped plan', async () => {
    const a = await csv('K,L,V\na|b,c,z\na,b|c,y\n" a ",b|c,second\n');
    const b = await csv('N,M,W\nc,a|b,z\nb|c,a,y\n');
    const composite: Rules = { keys: [[0, 1], [1, 0]], values: [[2, 2]], literal: false, trimKeys: false };
    expect(reconcile([a,b], composite).counts).toMatchObject({ same: 2, onlyA: 1 });
    expect(reconcile([a,b], { ...composite, trimKeys: true }).counts).toMatchObject({ same: 1, onlyA: 0, review: 1 });
    expect(validRules({ ...composite, values: [[-1, 2]] }, [3, 3])).toBe(false);
    expect(() => reconcile([a,b], { ...composite, values: [[2, 0]] })).toThrow('mapping');
  });

  it('allows a header-only side, and never truncates the list of duplicate source rows', async () => {
    const a = await csv('K,V\n' + Array.from({length: 25}, (_, i) => `a,${i}`).join('\n'));
    const b = await csv('K,V\n');
    const result = reconcile([a,b], rules);
    expect(result.counts.review).toBe(1);
    const report = read(exportReport([a,b], rules, result, false), { type: 'array' });
    expect(utils.sheet_to_json(report.Sheets['A source rows'])).toHaveLength(25);
    expect(reconcile([await csv('K,V\na,test\n'),b], rules).counts.onlyA).toBe(1);
  });
});
