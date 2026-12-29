export const limits = {
  bytes: 20 * 1024 * 1024, xml: 12 * 1024 * 1024, chars: 1_000_000,
  blocks: 20000, pages: 500
};
export type SourceError = 'type' | 'size' | 'large' | 'protected' | 'invalid' | 'noText' | 'font';
export class DocumentError extends Error {
  constructor(readonly issue: SourceError) { super(issue); }
}

export interface Block {
  heading?: 1 | 2;
  text: string;
  line: number;
  page?: number;
}
export interface DocumentText {
  name: string;
  format: 'pdf' | 'docx' | 'text';
  blocks: Block[];
  emptyPages: number[];
  uncertainPages: number[];
  revisions: boolean;
  graphics: boolean;
  hiddenText?: boolean;
}

/** 逐块收集正文，原行号由读取器决定；不把空行当成文本，也不静默截断原文。 */
export function collect(name: string, format: DocumentText['format']) {
  const document: DocumentText = {
    name, format, blocks: [], emptyPages: [], uncertainPages: [], revisions: false, graphics: false
  };
  let length = 0;
  function add(block: Block) {
    if (!block.text.trim()) return;
    length += block.text.length;
    if (length > limits.chars || document.blocks.length >= limits.blocks) throw new DocumentError('large');
    document.blocks.push(block);
  }
  return { document, add };
}

/** 读取指定格式的本机副本。按需加载解析器，不能读取的材料不混入已完成结果。 */
export async function readDocument(file: File, progress: (page: number, pages: number) => void) {
  if (!file.size) throw new DocumentError('invalid');
  if (file.size > limits.bytes) throw new DocumentError('size');
  const ext = file.name.split('.').pop()?.toLowerCase();
  let doc: DocumentText;
  if (ext === 'pdf') {
    const { readPdf } = await import('./pdf');
    doc = await readPdf(file, progress);
  } else if (ext === 'docx') {
    const { readWord } = await import('./word');
    doc = await readWord(file);
  } else if (ext === 'txt' || ext === 'md') {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (text.includes('\0')) throw new DocumentError('invalid');
    if (text.length > limits.chars) throw new DocumentError('large');
    const input = collect(file.name, 'text');
    text.split(/\r\n?|\n/).forEach((line, i) => input.add({ line: i + 1, text: line }));
    doc = input.document;
  } else throw new DocumentError('type');
  if (!doc.blocks.length) throw new DocumentError('noText');
  return doc;
}
