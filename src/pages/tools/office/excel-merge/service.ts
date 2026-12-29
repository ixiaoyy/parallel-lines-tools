import { read, SSF, utils, write, type CellObject } from 'xlsx';

import { readCsv } from './csv';
import { checkHeaders, limits, MergeError, type Cell, type Origin, type ReadTable, type Row } from './table';

export { limits, MergeError } from './table';

interface InputFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type SourceTable = ReadTable & { filename: string };
export interface SheetData {
  headers: string[];
  rows: Row[];
}
export interface MergedWorkbook extends SheetData {
  formulasWithoutValue: number;
}

const hasValue = (cell: CellObject | undefined) =>
  cell?.v !== undefined && cell.v !== null && cell.v !== '';

/** Excel 只读首张表，CSV 不猜测数据类型；两者都记录原始行号。 */
async function readTable(file: InputFile, inspectCells: boolean | 'merge' = false): Promise<ReadTable> {
  const buffer = await file.arrayBuffer();
  if (/\.csv$/i.test(file.name)) return readCsv(buffer, file.name);
  const start = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (start.join(',') !== '80,75,3,4')
    throw new MergeError('invalidWorkbook', { file: file.name });

  let workbook;
  try {
    workbook = read(buffer, {
      type: 'array',
      dense: true,
      sheets: 0,
      sheetRows: limits.rows + 2,
      ...(inspectCells ? { sheetStubs: true } : {}),
      cellNF: true,
      cellHTML: false
    });
  } catch {
    throw new MergeError('invalidWorkbook', { file: file.name });
  }
  if (workbook.bookType !== 'xlsx')
    throw new MergeError('invalidWorkbook', { file: file.name });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const ref = sheet?.['!fullref'] ?? sheet?.['!ref'];
  if (!ref || sheet?.['!type'])
    throw new MergeError('noSheet', { file: file.name });

  const used = utils.decode_range(ref);
  // Trim exterior styled/empty columns after checking the sheet's addressing limit.
  if (
    used.e.r > limits.rows + 1 ||
    used.e.c - used.s.c + 1 > limits.columns ||
    (used.e.r - used.s.r + 1) * (used.e.c - used.s.c + 1) > limits.cells
  )
    throw new MergeError('tooLarge', { file: file.name });
  if (sheet['!merges']?.length)
    throw new MergeError('mergedCells', { file: file.name });

  const getCell = (r: number, c: number): CellObject | undefined =>
    sheet['!data']?.[r]?.[c];
  let left = Number.POSITIVE_INFINITY;
  let right = -1;
  let firstRow = -1;
  for (let r = used.s.r; r <= used.e.r; r++)
    for (let c = used.s.c; c <= used.e.c; c++) {
      const cell = getCell(r, c);
      if (!hasValue(cell) && !cell?.f && !(inspectCells && cell?.F)) continue;
      if (firstRow < 0) firstRow = r;
      left = Math.min(c, left);
      right = Math.max(c, right);
    }
  if (firstRow < 0) throw new MergeError('noSheet', { file: file.name });

  const headers: string[] = [];
  for (let c = left; c <= right; c++) {
    const cell = getCell(firstRow, c);
    if (inspectCells && (cell?.f || cell?.F || cell?.t === 'e'))
      throw new MergeError('invalidHeader', { file: file.name, column: utils.encode_col(c) });
    const header = hasValue(cell) ? String(cell!.v).trim() : '';
    headers.push(header);
  }

  checkHeaders(headers, file.name, left);
  const rows: Row[] = [];
  const origins: Origin[] = [];
  let formulasWithoutValue = 0;
  const date1904 = !!workbook.Workbook?.WBProps?.date1904;
  for (let r = firstRow + 1; r <= used.e.r; r++) {
    let nonempty = false;
    const row: Row = [];
    const origin: Origin = { line: r + 1 };
    for (let c = left; c <= right; c++) {
      const cell = getCell(r, c);
      if (cell?.f) nonempty = true;
      // 核对不把公式缓存或解析器补出的值当原始事实，单独记录受影响的列。
      if (inspectCells === true && (cell?.f || cell?.F || cell?.t === 'e')) {
        nonempty = true;
        const hasError = cell.t === 'e' && (!(cell.f || cell.F) || hasValue(cell));
        (origin.diagnostics ??= []).push({ column: c - left, issue: hasError ? 'cellError' : 'formula' });
        row.push(hasError ? { value: cell.w ?? '#ERROR!' } : null);
        continue;
      }
      if (!hasValue(cell)) {
        if ((cell?.f || (inspectCells && cell?.F)) && cell?.v == null) {
          nonempty = true;
          formulasWithoutValue++;
          origin.issue = 'formula';
        }
        row.push(null);
        continue;
      }
      nonempty = true;
      const value = cell!.v;
      if (cell!.t === 'e') {
        origin.issue = 'cellError';
        row.push({ value: cell!.w ?? '#ERROR!' });
      } else if (typeof value === 'number' && Number.isSafeInteger(value) &&
          typeof cell!.z === 'string' && /^0{2,}$/.test(cell!.z) &&
          /^0\d+$/.test(cell!.w ?? '')) {
        // 00000 等纯补零格式的编号按显示文本保留，不推测普通数值原本有几位。
        row.push({ value: cell!.w! });
      } else if (
        typeof value === 'number' &&
        typeof cell!.z === 'string' &&
        SSF.is_date(cell!.z)
      ) {
        // Elapsed times and time-of-day display formats do not use the workbook's epoch.
        const format = cell!.z.replace(/"[^"]*"|\\.|\[[^hms\]][^\]]*\]/gi, '');
        const calendarDate =
          /[yd]/i.test(format) ||
          (/m/i.test(format) && !/[hs]|\[m/i.test(format));
        row.push({
          value: value + (date1904 && calendarDate ? 1462 : 0),
          dateFormat: cell!.z
        });
      } else if (typeof value === 'number' || typeof value === 'boolean')
        row.push({ value });
      else row.push({ value: String(value) });
    }
    if (nonempty) {
      rows.push(row);
      origins.push(origin);
    }
  }
  return { headers, rows, origins, formulasWithoutValue };
}

/** 默认核对逐列记录公式和错误；合并及月报采用原合并口径，只使用已存结果，缺缓存或错误标记整行。 */
export async function readSourceTable(file: InputFile, mode: 'compare' | 'merge' = 'compare'): Promise<SourceTable> {
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new MergeError('fileType', { file: file.name });
  if (file.size > limits.bytes) throw new MergeError('fileSize');
  if (!file.size) throw new MergeError('noSheet', { file: file.name });
  return { ...await readTable(file, mode === 'merge' ? 'merge' : true), filename: file.name };
}

/** 一次读取，后续调整映射和去重不重新解压工作簿。单文件可单独清洗。 */
export async function readBatch(files: InputFile[]): Promise<SourceTable[]> {
  if (!files.length || files.length > limits.files) throw new MergeError('fileCount');
  if (files.reduce((total, file) => total + file.size, 0) > limits.bytes)
    throw new MergeError('fileSize');

  const chosen = new Set<string>();
  const headers = new Set<string>();
  const tables: SourceTable[] = [];
  let count = 0;
  for (const file of files) {
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new MergeError('fileType', { file: file.name });
    if (chosen.has(file.name)) throw new MergeError('sameName', { file: file.name });
    chosen.add(file.name);
    const table = await readTable(file);
    table.headers.forEach(header => headers.add(header));
    count += table.rows.length;
    if (count > limits.rows || headers.size > limits.columns || count * (headers.size + 1) > limits.cells)
      throw new MergeError('tooLarge', { file: file.name });
    tables.push({ ...table, filename: file.name });
  }
  if (!count) throw new MergeError('noRows');
  return tables;
}

/** 按文件和原始行序对齐，拒绝同一张表内的列覆盖。最后一列始终是独立的来源标签。 */
export function alignTables(tables: SourceTable[], columns: string[][], sourceHeader: string) {
  const headers = [...new Set(columns.flat())];
  const positions = new Map(headers.map((name, index) => [name, index]));
  let label = sourceHeader;
  for (let n = 2; positions.has(label); n++) label = sourceHeader + ' (' + n + ')';
  headers.push(label);
  const rows: Row[] = [];
  const origins: Origin[] = [];
  let formulasWithoutValue = 0;
  tables.forEach((table, i) => {
    checkHeaders(columns[i], table.filename);
    const targets = columns[i].map(name => positions.get(name)!);
    formulasWithoutValue += table.formulasWithoutValue;
    table.rows.forEach((row, j) => {
      const full: Row = Array(headers.length).fill(null);
      targets.forEach((column, c) => (full[column] = row[c]));
      full[headers.length - 1] = { value: table.filename };
      rows.push(full);
      origins.push(table.origins[j]);
    });
  });
  return { headers, rows, formulasWithoutValue, origins };
}

/** 保留原按表头合并入口的双文件起点、不去重及结果结构。 */
export async function mergeWorkbooks(files: InputFile[], sourceHeader: string): Promise<MergedWorkbook> {
  if (files.length < 2) throw new MergeError('fileCount');
  const tables = await readBatch(files);
  const { headers, rows, formulasWithoutValue } = alignTables(tables, tables.map(t => t.headers), sourceHeader);
  return { headers, rows, formulasWithoutValue };
}

export function previewValue(cell: Cell | null): string {
  if (!cell) return '';
  if (cell.dateFormat) {
    try {
      return SSF.format(cell.dateFormat, Number(cell.value));
    } catch {
      // A nonstandard source date format should not prevent preview/download.
    }
  }
  return String(cell.value);
}

/** 所有文字（包括等号开头的 CSV 字段）按字符串写入，不执行原表公式。 */
function toSheet({ headers, rows }: SheetData) {
  return utils.aoa_to_sheet(
    [
      headers,
      ...rows.map((row) =>
        row.map((cell) => {
          if (!cell) return null;
          return {
            t:
              typeof cell.value === 'string'
                ? 's'
                : typeof cell.value === 'boolean'
                  ? 'b'
                  : 'n',
            v: cell.value,
            ...(cell.dateFormat ? { z: cell.dateFormat } : {})
          } satisfies CellObject;
        })
      )
    ],
    { dense: true }
  );
}

/** 仅有复核行时追加明细；原来的普通合并仍输出单工作表。 */
export function exportWorkbook(
  result: MergedWorkbook, sheetName: string, ...details: ((SheetData & { name: string }) | undefined)[]
): ArrayBuffer {
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, toSheet(result), sheetName);
  for (const sheet of details) {
    if (sheet?.rows.length) utils.book_append_sheet(workbook, toSheet(sheet), sheet.name);
  }
  return write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    compression: true
  });
}
