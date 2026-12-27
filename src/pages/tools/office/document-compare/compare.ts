import { diffArrays, diffChars } from 'diff';
import type { Block, DocumentText } from '../../../../features/documents/source';

export interface Change {
  type: 'edit' | 'add' | 'delete';
  before?: number;
  after?: number;
  uncertain: boolean;
  parts?: { value: string; added: boolean; removed: boolean }[];
}
export interface Comparison {
  equal: number;
  changes: Change[];
}

/** 文档按原文单位对齐。修改候选只有在两侧相邻变更数量相等时按序配对，不擅自把多段拼成一段。 */
export function compare(base: DocumentText, other: DocumentText, normalize: boolean): Comparison | null {
  const key = (block: Block) => normalize ? block.text.trim().replace(/\s+/g, ' ') : block.text;
  const chunks = diffArrays(base.blocks.map(key), other.blocks.map(key), {
    timeout: 5000, maxEditLength: 2500
  });
  if (!chunks) return null;
  let oldIndex = 0;
  let newIndex = 0;
  let equal = 0;
  const changes: Change[] = [];
  for (let i = 0; i < chunks.length;) {
    const current = chunks[i];
    if (!current.added && !current.removed) {
      oldIndex += current.count;
      newIndex += current.count;
      equal += current.count;
      i++;
      continue;
    }
    const from = oldIndex;
    const to = newIndex;
    while (i < chunks.length && (chunks[i].added || chunks[i].removed)) {
      if (chunks[i].removed) oldIndex += chunks[i].count;
      else newIndex += chunks[i].count;
      i++;
    }
    const lost = oldIndex - from;
    const gained = newIndex - to;
    if (lost !== gained) {
      const uncertain = !!(lost && gained);
      for (let j = from; j < oldIndex; j++) changes.push({ type: 'delete', before: j, uncertain });
      for (let j = to; j < newIndex; j++) changes.push({ type: 'add', after: j, uncertain });
      continue;
    }

    // 超长段落或差异过大时仍完整保留前后原文，但不把粗略对齐误标为精确到字符。
    for (let j = 0; j < lost; j++) {
      const before = from + j;
      const after = to + j;
      const left = base.blocks[before];
      const right = other.blocks[after];
      // 同一段还有正文变化时，也要沿用段落对齐的空白规则。预算仍按原文长度计算。
      const detail = left.text.length + right.text.length <= 12000
        ? diffChars(key(left), key(right), { timeout: 40, maxEditLength: 600 }) : undefined;
      const parts = detail?.map(({ value, added, removed }) => ({ value, added: !!added, removed: !!removed }));
      changes.push({ type: 'edit', before, after, uncertain: lost > 1 || !parts || !parts.some(p => !p.added && !p.removed), parts });
    }
  }
  return { equal, changes };
}
