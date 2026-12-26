import { checkHeaders, limits, MergeError, type ReadTable } from './table';

interface RecordRow {
  line: number;
  fields: string[];
}

/** 逗号分隔的 UTF-8 CSV。逐个逻辑记录读取，保留引号内换行、转义引号及未清洗的原始文本。 */
export function readCsv(buffer: ArrayBuffer, file: string): ReadTable {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new MergeError('csvEncoding', { file });
  }
  if (text.includes('\0')) throw new MergeError('csvEncoding', { file });

  const records: RecordRow[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  let line = 1;
  let start = 1;
  let cells = 0;
  // 通用 splitCsv 按换行分割并 trim，不适用于需要保留编号和多行字段的合并。
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (quoted && ch !== '"') {
      if (ch === undefined) throw new MergeError('csvSyntax', { file, line: start });
      if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) line++;
      field += ch;
    } else if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted) {
        quoted = false;
        closed = true;
      } else if (!closed && !field) {
        quoted = true;
      } else {
        throw new MergeError('csvSyntax', { file, line: start });
      }
    } else if (ch === ',' || ch === '\n' || ch === '\r' || ch === undefined) {
      fields.push(field);
      if (fields.length > limits.columns) throw new MergeError('tooLarge', { file });
      field = '';
      closed = false;
      if (ch === ',') continue;
      if (fields.some(value => value !== '')) {
        cells += fields.length;
        if (records.length > limits.rows || cells > limits.cells) throw new MergeError('tooLarge', { file });
        records.push({ line: start, fields });
      }
      fields = [];
      if (ch === '\r' && text[i + 1] === '\n') i++;
      start = ++line;
    } else {
      if (closed) throw new MergeError('csvSyntax', { file, line: start });
      field += ch;
    }
    // Excel 对单元格文本有上限，提前阻止写出时截断。
    if (field.length > 32767) throw new MergeError('csvLength', { file, line: start });
  }

  const [head, ...data] = records;
  if (!head) throw new MergeError('noSheet', { file });
  const headers = head.fields.map(value => value.trim());
  if (headers.length === 1 && /[;\t]/.test(headers[0])) {
    throw new MergeError('csvSyntax', { file, line: head.line });
  }
  checkHeaders(headers, file);
  const rows = data.map(({ fields, line }) => {
    // 结构不明时整批停止，不能截断额外列或把短行误认为正常的空值。
    if (fields.length !== headers.length) throw new MergeError('csvWidth', { file, line });
    return fields.map(value => value === '' ? null : { value });
  });
  return { headers, rows, origins: data.map(({ line }) => ({ line })), formulasWithoutValue: 0 };
}
