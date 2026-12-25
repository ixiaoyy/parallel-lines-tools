import type { DocumentText } from './source';
import { batchLimit, safeText, type Segment } from './segments';

/** 只导出已勾选的文字和原位置，不带原件、正文缓存或模型回答。 */
export function downloadPersonalExcerpts(doc: DocumentText, selected: Segment[]) {
  if (!selected.length || selected.length > batchLimit || selected.some(segment => !safeText(segment.text))) return false;
  const payload = {
    version: 1,
    type: 'pingx-personal-document-excerpts',
    name: doc.name.slice(0, 250),
    format: doc.format,
    flags: {
      unreadPages: doc.emptyPages.length,
      uncertainPages: doc.uncertainPages.length,
      revisions: doc.revisions,
      graphics: doc.graphics
    },
    excerpts: selected.map(segment => {
      const block = doc.blocks[segment.block];
      return { text: segment.text, line: block.line, ...(block.page ? { page: block.page } : {}), part: segment.part };
    })
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pingx-document-excerpts.json';
  a.click();
  return true;
}
