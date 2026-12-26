import { describe, expect, it } from 'vitest';
import { read, utils } from 'xlsx';
import JSZip from 'jszip';
import { alignTables, readBatch } from '../service';
import { review } from '../review';
import { analyze, centsOf, monthOf, summaryOf } from './monthly';
import { buildReport } from './workbook';

const columns = { date: 0, group: 1, amount: 2 };
const sample = [
  '日期,商品,销售额,订单号',
  '2025-12-31,001,0.10,1',
  '2025-12-31,001,0.20,2',
  '2025-12-31,002,120.70,3',
  '2026-01-01,002,100,4',
  '2026-01-06,001,0,5',
  '2026-01-06,001,0,5',
  '2026-01-07,003,-2.30,6',
  '2026-03-02,002,1,7',
  '2026-02-29,001,800,8',
  '2026-02-01,002,,9',
  '2026-01-02,,12,10',
];

/** 同一组来源行经过真实的 CSV 读取、映射与去重，而不是从汇总结果拼回原表。 */
async function prepare(rows = sample) {
  const bytes = new TextEncoder().encode(rows.join('\n'));
  const tables = await readBatch([{ name: 'sales.csv', size: bytes.length, arrayBuffer: async () => bytes.buffer }]);
  return review(alignTables(tables, [tables[0].headers], '来源'), '订单号', false, 'ask');
}

describe('monthly amounts', () => {
  it('uses integer cents, strict calendar dates and the original Excel date format', () => {
    expect(centsOf({value:'-1,230.09'})).toBe(-123009);
    for (const value of [true,'','1.235','12,00','1e2','￥100','10000000000000']) expect(centsOf({value})).toBeNull();
    expect(monthOf({value:'2024年2月29日'})).toBe('2024-02');
    expect(monthOf({value: 45292, dateFormat:'yyyy-mm-dd'})).toBe('2024-01');
    expect(monthOf({value: 0.5, dateFormat:'hh:mm'})).toBeNull();
    for (const value of ['2025-02-29','2026-14','2026-00','20260132','01/02/2024']) expect(monthOf({value})).toBeNull();
  });

  it('does not invent zero sales for calendar gaps or missing groups; keeps a row ledger after deduplication', async () => {
    const report = analyze(await prepare(), columns);
    expect(report.months.map(m => [m.month,m.cents,m.delta])).toEqual([
      ['2025-12',12100,undefined],['2026-01',9770,-2330],['2026-03',100,undefined]
    ]);
    expect(report.declines.map(p => [p.name,p.delta])).toEqual([['002',-2070],['001',-30]]);
    expect(report.skipped.map(row => [row.line,row.reason])).toEqual([[10,'date'],[11,'amount'],[12,'group'],[7,'removed']]);
    expect(report.included.length + report.skipped.length).toBe(report.input);
    const json = JSON.stringify(summaryOf(report));
    expect(json).not.toContain('sales.csv');
    expect(json).not.toContain('"002"');
    expect(summaryOf(report).drops[0]).toEqual(['2026-01',2,12070,10000,-2070]);
  });

  it('uses the written calendar day and does not invent a month for ambiguous dates or times', () => {
    for (const value of ['2024-02-29 23:59:59', '2024-02-01T00:00:00.001', '2024/2/1 8:00',
      '2024.02.01', '20240229', '2024年2月29日 16:45', '2024年2月', '202402']) {
      expect(monthOf({ value })).toBe('2024-02');
    }
    for (const value of ['2023-02-29 13:00', '2024/02-29', '2024年02.29日', '2024-02 10:00',
      '2024-02-29 24:00:00', '2024-02-01T08:60', '2024-02-01 08:45:60',
      '2024-02-29T23:00:00Z', '2024-02-29T23:00:00-08:00', '2024-02-01 12:30 extra']) {
      expect(monthOf({ value })).toBeNull();
    }
    for (const dateFormat of ['[Red]hh:mm', 'hh:mm:ss "days"', '[h]:mm', 'hh:mm\\d']) {
      expect(monthOf({ value: 45292, dateFormat })).toBeNull();
    }
    expect(monthOf({ value: 45292.5, dateFormat: '[Red]yyyy-mm-dd hh:mm' })).toBe('2024-01');
  });

  it('ranks the same product across months from its own group rows, not the percentage drop', async () => {
    const data = analyze(await prepare([
      sample[0], '2025-12-31 19:40:00,蓝笔,320.25,1', '2025-12-31,蓝笔,10.00,2',
      '2025-12-10,本子,100,3', '2026-01-01T00:00:01,蓝笔,15.25,4',
      '2026-01-05,蓝笔,10,5', '2026-01-03,本子,20,6', '2026-02-01 08:00,本子,10.00,7',
      '2026-02-29,本子,42,8', '2026-04,蓝笔,0.25,9',
      '2025-12,=1+1,9.00,10', '2026-01,=1+1,0,11'
    ]), columns);
    expect(data.months.map(row => row.cents)).toEqual([43925, 4525, 1000, 25]);
    expect(data.skipped.map(row => row.line)).toEqual([9]);
    expect(data.declines.map(row => [row.month, row.name, row.delta])).toEqual([
      ['2026-01', '蓝笔', -30500], ['2026-01', '本子', -8000],
      ['2026-02', '本子', -1000], ['2026-01', '=1+1', -900]
    ]);
    const book = read(await buildReport(data, '', true));
    const notes = book.Sheets['报告说明'];
    expect(notes.A9).toMatchObject({ f: "-'分组对比'!F5", v: 305 });
    expect(notes.B9.v).toBe('蓝笔');
    expect(notes.A11).toMatchObject({ f: "-'分组对比'!F8", v: 10 });
    expect(notes.E11).toMatchObject({ f: "'分组对比'!E8", v: 20 });
    expect(notes.F11).toMatchObject({ f: "'分组对比'!D8", v: 10 });
    expect(notes.G11.v).toBe(8);
    expect(notes.B12).toMatchObject({ t: 's', v: '=1+1' });
    expect(notes.B12.f).toBeUndefined();
    expect(book.Sheets['月度汇总'].C5).toBeUndefined();
    expect(JSON.stringify(summaryOf(data))).not.toContain('蓝笔');
  });

  it('keeps the native chart on the last twelve available months without shortening the ledger', async () => {
    const rows = Array.from({length:14}, (_, i) =>
      (2025 + Math.floor(i/12)) + '-' + ((i%12)+1) + '-01 14:00,A,' + i + ',' + i);
    const data = analyze(await prepare([sample[0], ...rows]), { ...columns, group: -1 });
    const bytes = await buildReport(data, '', false);
    const chart = await (await JSZip.loadAsync(bytes)).file('xl/charts/chart1.xml')!.async('string');
    expect(chart).toContain("'Monthly'!$A$4:$A$15");
    expect(chart).toContain("'Monthly'!$B$4:$B$15");
    // 只有数据引用不足以保证 Excel 展示刻度，横轴和纵轴都必须显式可见。
    for (const name of ['catAx', 'valAx']) {
      const axis = chart.split('<c:' + name + '>')[1]?.split('</c:' + name + '>')[0];
      expect(axis).toContain('<c:delete val="0"/>');
    }
    expect(chart).not.toContain('2025-02');
    expect(chart).toContain('2026-02');
    const book = read(bytes);
    expect(book.Sheets.Monthly.B2.v).toBe(0);
    expect(book.Sheets.Monthly.E3).toBeUndefined();
    expect(book.Sheets.Monthly.B15.v).toBe(13);
    expect(book.Sheets.Notes.A8).toBeUndefined();
  });

  it('blocks invalid column choices, unresolved conflicts and oversized totals', async () => {
    const data = await prepare();
    expect(() => analyze(data, {...columns,group:0})).toThrow('columns');
    expect(() => analyze({...data,needsDecision:true},columns)).toThrow('columns');
    const big = await prepare([sample[0],'2025-02,A,9999999999999.99,1','2025-02,B,0.01,2']);
    expect(() => analyze(big,columns)).toThrow('overflow');
  });

  it('embeds a native chart, linked formulas with cached values, and only literal commentary', async () => {
    const data = analyze(await prepare(), columns);
    const file = await buildReport(data, '=1+1', true);
    const book = read(file);
    expect(book.SheetNames).toEqual(['月度汇总','分组对比','原行追溯','未计入','报告说明']);
    expect(book.Sheets['月度汇总'].B2).toMatchObject({f:"SUM('原行追溯'!H2:H4)/100",v:121});
    expect(book.Sheets['月度汇总'].D3).toMatchObject({f:'ROUND(B3-C3,2)',v:-23.30});
    expect(book.Sheets['月度汇总'].C4).toBeUndefined();
    expect(book.Sheets['分组对比'].E4).toMatchObject({f:'D3',v:120.7});
    expect(book.Sheets['报告说明'].B6).toMatchObject({t:'s',v:'=1+1'});
    expect(book.Sheets['报告说明'].B6.f).toBeUndefined();
    expect(utils.sheet_to_json(book.Sheets['未计入'])).toHaveLength(4);
    const zip = await JSZip.loadAsync(file);
    expect(await zip.file('xl/charts/chart1.xml')!.async('string')).toContain("'月度汇总'!$B$2:$B$4");
  });
});
