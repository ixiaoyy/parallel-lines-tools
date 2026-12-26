import type { DocumentText } from './source';
import { citation } from './references';

export type Segment = { id: number; block: number; part: number; text: string };
const encoder = new TextEncoder();
export const batchLimit = 6;
export const textBudget = 4800;

/** 按正文顺序分段。长段优先沿句界切分，不丢字，也不拆 Unicode 代理对。 */
export function segmentsOf(doc: DocumentText): Segment[] {
  const segments: Segment[] = [];
  doc.blocks.forEach((b, block) => {
    const sentences = b.text.match(/[^。！？!?\n]*[。！？!?\n]+|[^。！？!?\n]+$/gu) ?? [b.text];
    let text = '';
    let part = 0;
    const add = () => {
      if (text.trim()) segments.push({ id: segments.length + 1, block, part: ++part, text });
      text = '';
    };
    for (const sentence of sentences) {
      if (encoder.encode(text + sentence).length <= 1800) { text += sentence; continue; }
      add();
      let size = 0;
      for (const ch of sentence) {
        const bytes = encoder.encode(ch).length;
        if (size + bytes > 1800) { add(); size = 0; }
        text += ch;
        size += bytes;
      }
    }
    add();
  });
  return segments;
}

export function safeText(text: string) {
  return !!text.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(text);
}

export function location(doc: DocumentText, seg: Segment, zh: boolean) {
  return citation(doc, doc.blocks[seg.block], zh) + (seg.part > 1 ? ' · ' + (zh ? '分段 ' : 'Part ') + seg.part : '');
}
