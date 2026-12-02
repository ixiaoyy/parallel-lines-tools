import { describe, expect, it } from 'vitest';
import { read, utils, write, type WorkSheet } from 'xlsx';
import { exportWorkbook, limits, mergeWorkbooks } from './service';

function input(name: string, data: WorkSheet | unknown[][], date1904 = false) {
  const book = utils.book_new();
  if (date1904) book.Workbook = { WBProps: { date1904: true } };
  utils.book_append_sheet(
    book,
    Array.isArray(data) ? utils.aoa_to_sheet(data) : data,
    'First'
  );
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([['This sheet is ignored'], [123]]),
    'Second'
  );
  const buffer: ArrayBuffer = write(book, { type: 'array', bookType: 'xlsx' });
  return { name, size: buffer.byteLength, arrayBuffer: async () => buffer };
}

describe('Excel header merge', () => {
  it('real XLSX round-trip with reorder, union, missing values, sources and cell types', async () => {
    const merged = await mergeWorkbooks(
      [
        input('上海.xlsx', [
          [' 姓名 ', '部门', '来源文件'],
          ['李雷', '销售', '手工'],
          [],
          ['韩梅梅', '=1+1', false]
        ]),
        input('北京.XLSX', [
          ['部门', '姓名', '金额'],
          ['技术', '王五', 0],
          [null, '张三', 20.5]
        ])
      ],
      '来源文件'
    );
    const bytes = exportWorkbook(merged, '合并结果');
    expect([...new Uint8Array(bytes, 0, 4)]).toEqual([80, 75, 3, 4]);
    const book = read(bytes);
    expect(book.SheetNames).toEqual(['合并结果']);
    const sheet = book.Sheets['合并结果'];
    expect(utils.sheet_to_json(sheet, { header: 1, defval: null })).toEqual([
      ['姓名', '部门', '来源文件', '金额', '来源文件 (2)'],
      ['李雷', '销售', '手工', null, '上海.xlsx'],
      ['韩梅梅', '=1+1', false, null, '上海.xlsx'],
      ['王五', '技术', null, 0, '北京.XLSX'],
      ['张三', null, null, 20.5, '北京.XLSX']
    ]);
    expect(sheet.B3).toMatchObject({ t: 's', v: '=1+1' });
    expect(sheet.B3.f).toBeUndefined();
  });

  it('keeps cached formula values, warns about uncached formulas, and keeps date vs. elapsed time formats', async () => {
    const first = input(
      'first.xlsx',
      {
        A1: { t: 's', v: '结果' },
        B1: { t: 's', v: '日期' },
        C1: { t: 's', v: '耗时' },
        A2: { t: 'n', v: 5, f: '3+2' },
        A3: { t: 'n', f: '10+2' },
        B2: { t: 'n', v: 0, z: 'yyyy-mm-dd' },
        C2: { t: 'n', v: 1.5, z: '[h]:mm' },
        '!ref': 'A1:C3'
      },
      true
    );
    const result = await mergeWorkbooks(
      [first, input('empty.xlsx', [['结果']])],
      '来源文件'
    );
    expect(result.formulasWithoutValue).toBe(1);
    const output = read(exportWorkbook(result, '结果'), { cellNF: true })
      .Sheets['结果'];
    expect(output.A2).toMatchObject({ t: 'n', v: 5 });
    expect(output.A2.f).toBeUndefined();
    expect(output.A3).toBeUndefined();
    expect(output.B2.w).toBe('1904-01-01');
    expect(output.C2.w).toBe('36:00');
  });

  it('refuses ambiguous headers and merged cells with the offending file/column', async () => {
    const companion = input('other.xlsx', [['A'], [3]]);
    await expect(
      mergeWorkbooks(
        [
          input('dup.xlsx', [
            ['A', ' A '],
            [1, 2]
          ]),
          companion
        ],
        'source'
      )
    ).rejects.toMatchObject({
      issue: 'duplicateHeader',
      detail: { file: 'dup.xlsx', column: 'B', header: 'A' }
    });
    await expect(
      mergeWorkbooks(
        [
          input('blank.xlsx', [
            ['A', ' '],
            [1, 2]
          ]),
          companion
        ],
        'source'
      )
    ).rejects.toMatchObject({
      issue: 'blankHeader',
      detail: { file: 'blank.xlsx', column: 'B' }
    });
    const sheet = utils.aoa_to_sheet([
      ['A', 'B'],
      [1, 2]
    ]);
    sheet['!merges'] = [utils.decode_range('A1:B1')];
    await expect(
      mergeWorkbooks([input('merged.xlsx', sheet), companion], 'source')
    ).rejects.toMatchObject({
      issue: 'mergedCells',
      detail: { file: 'merged.xlsx' }
    });
  });

  it('refuses unsafe file sizes, invalid/renamed inputs, duplicate filenames, oversized ranges, and header-only output', async () => {
    const companion = input('other.xlsx', [['A']]);
    const merge = (first: typeof companion) =>
      mergeWorkbooks([first, companion], 'source');
    await expect(
      merge({ ...companion, size: limits.bytes })
    ).rejects.toMatchObject({ issue: 'fileSize' });
    await expect(
      merge({ ...companion, name: 'renamed.xls' })
    ).rejects.toMatchObject({ issue: 'fileType' });
    await expect(
      merge({
        name: 'broken.xlsx',
        size: 4,
        arrayBuffer: async () => new ArrayBuffer(4)
      })
    ).rejects.toMatchObject({ issue: 'invalidWorkbook' });
    await expect(merge(companion)).rejects.toMatchObject({ issue: 'sameName' });
    await expect(
      merge(
        input('too-wide.xlsx', {
          A1: { t: 's', v: 'A' },
          CX2: { t: 'n', v: 1 },
          '!ref': 'A1:CX2'
        })
      )
    ).rejects.toMatchObject({ issue: 'tooLarge' });
    await expect(
      merge(input('only-headers.xlsx', [['B']]))
    ).rejects.toMatchObject({ issue: 'noRows' });
  });
});
