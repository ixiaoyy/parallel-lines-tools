import { utils } from 'xlsx';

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
  | 'invalidHeader'
  | 'duplicateHeader'
  | 'noRows'
  | 'csvEncoding'
  | 'csvSyntax'
  | 'csvWidth'
  | 'csvLength';

export class MergeError extends Error {
  constructor(
    readonly issue: MergeIssue,
    readonly detail: { file?: string; line?: number; column?: string; header?: string } = {}
  ) {
    super(issue);
  }
}

export type CellIssue = 'formula' | 'cellError';
export type Origin = {
  line: number;
  issue?: CellIssue;
  diagnostics?: { column: number; issue: CellIssue }[];
};
export type Cell = { value: string | number | boolean; dateFormat?: string };
export type Row = (Cell | null)[];
export interface ReadTable {
  headers: string[];
  rows: Row[];
  origins: Origin[];
  formulasWithoutValue: number;
}

/** 两种格式沿用相同的列名规则；Excel 提供原始列偏移，便于定位错误。 */
export function checkHeaders(headers: string[], file: string, offset = 0) {
  const seen = new Set<string>();
  headers.forEach((header, index) => {
    const detail = { file, header, column: utils.encode_col(index + offset) };
    if (!header) throw new MergeError('blankHeader', detail);
    if (seen.has(header)) throw new MergeError('duplicateHeader', detail);
    seen.add(header);
  });
}
