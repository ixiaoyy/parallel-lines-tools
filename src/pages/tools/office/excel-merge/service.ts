import { read, SSF, utils, write, type CellObject } from 'xlsx';

export const limits = {
  files: 20,
  bytes: 20 * 1024 * 1024,
  rows: 25_000,
  columns: 100,
  cells: 500_000
};

export type MergeIssue =
  | 'fileCount'
  | 'fileType'
  | 'fileSize'
  | 'sameName'
  | 'invalidWorkbook'
  | 'noSheet'
  | 'tooLarge'
  | 'mergedCells'
  | 'blankHeader'
  | 'duplicateHeader'
  | 'noRows';

export class MergeError extends Error {
  constructor(
    readonly issue: MergeIssue,
    readonly detail: { file?: string; column?: string; header?: string } = {}
  ) {
    super(issue);
  }
}

interface InputFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

type Cell = { value: string | number | boolean; dateFormat?: string };
type Row = (Cell | null)[];
interface ReadTable {
  headers: string[];
  rows: Row[];
  formulasWithoutValue: number;
}
export interface MergedWorkbook {
  headers: string[];
  rows: Row[];
  formulasWithoutValue: number;
}

const hasValue = (cell: CellObject | undefined) =>
  cell?.v !== undefined && cell.v !== null && cell.v !== '';

async function readTable(file: InputFile): Promise<ReadTable> {
  const buffer = await file.arrayBuffer();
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
      if (!hasValue(cell) && !cell?.f) continue;
      if (firstRow < 0) firstRow = r;
      left = Math.min(c, left);
      right = Math.max(c, right);
    }
  if (firstRow < 0) throw new MergeError('noSheet', { file: file.name });

  const headers: string[] = [];
  const seen = new Set<string>();
  for (let c = left; c <= right; c++) {
    const cell = getCell(firstRow, c);
    const header = hasValue(cell) ? String(cell!.v).trim() : '';
    const detail = { file: file.name, column: utils.encode_col(c), header };
    if (!header) throw new MergeError('blankHeader', detail);
    if (seen.has(header)) throw new MergeError('duplicateHeader', detail);
    headers.push(header);
    seen.add(header);
  }

  const rows: Row[] = [];
  let formulasWithoutValue = 0;
  const date1904 = !!workbook.Workbook?.WBProps?.date1904;
  for (let r = firstRow + 1; r <= used.e.r; r++) {
    let nonempty = false;
    const row: Row = [];
    for (let c = left; c <= right; c++) {
      const cell = getCell(r, c);
      if (cell?.f) nonempty = true;
      if (!hasValue(cell)) {
        if (cell?.f && cell.v == null) formulasWithoutValue++;
        row.push(null);
        continue;
      }
      nonempty = true;
      const value = cell!.v;
      if (cell!.t === 'e') row.push({ value: cell!.w ?? '#ERROR!' });
      else if (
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
    if (nonempty) rows.push(row);
  }
  return { headers, rows, formulasWithoutValue };
}

export async function mergeWorkbooks(
  files: InputFile[],
  sourceHeader: string
): Promise<MergedWorkbook> {
  if (files.length < 2 || files.length > limits.files)
    throw new MergeError('fileCount');
  if (files.reduce((total, file) => total + file.size, 0) > limits.bytes)
    throw new MergeError('fileSize');

  const chosen = new Set<string>();
  const headers: string[] = [];
  const positions = new Map<string, number>();
  const blocks: { columns: number[]; rows: Row[]; filename: string }[] = [];
  let rowCount = 0;
  let formulasWithoutValue = 0;
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.xlsx'))
      throw new MergeError('fileType', { file: file.name });
    if (chosen.has(file.name))
      throw new MergeError('sameName', { file: file.name });
    chosen.add(file.name);
    const table = await readTable(file);
    const columns = table.headers.map((header) => {
      if (!positions.has(header)) {
        positions.set(header, headers.length);
        headers.push(header);
      }
      return positions.get(header)!;
    });
    rowCount += table.rows.length;
    formulasWithoutValue += table.formulasWithoutValue;
    if (
      rowCount > limits.rows ||
      headers.length > limits.columns ||
      rowCount * (headers.length + 1) > limits.cells
    )
      throw new MergeError('tooLarge');
    blocks.push({ columns, rows: table.rows, filename: file.name });
  }
  if (!rowCount) throw new MergeError('noRows');

  let label = sourceHeader;
  for (let n = 2; positions.has(label); n++) label = `${sourceHeader} (${n})`;
  headers.push(label);
  const rows = blocks.flatMap(({ columns, rows, filename }) =>
    rows.map((row) => {
      const full: Row = Array(headers.length).fill(null);
      columns.forEach((column, c) => (full[column] = row[c]));
      full[headers.length - 1] = { value: filename };
      return full;
    })
  );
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

export function exportWorkbook(
  { headers, rows }: MergedWorkbook,
  sheetName: string
): ArrayBuffer {
  const sheet = utils.aoa_to_sheet(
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
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, sheetName);
  return write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    compression: true
  });
}
