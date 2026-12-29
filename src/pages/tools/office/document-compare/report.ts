import { escapeMarkup } from 'utils/string';
import { citation, warnings } from '../../../../features/documents/references';
export { citation, warnings } from '../../../../features/documents/references';
import type { DocumentText } from '../../../../features/documents/source';
import type { Change, Comparison } from './compare';

export type Batch = { order?:number[]; docs: DocumentText[]; results: Comparison[]; normalize: boolean };

export const names = {
  edit: ['修改候选', 'Possible edit'],
  delete: ['删除', 'Removed'],
  add: ['新增', 'Added']
};

/** 将差异片段映回本侧原文。两侧空白可能不同，不能用一侧的格式覆盖另一侧。 */
export function passageParts(change: Change, original: string, left: boolean, normalize: boolean) {
  if (!change.parts) return [{ text: original, changed: true }];
  const parts = change.parts.filter(part => left ? !part.added : !part.removed);
  if (!normalize) return parts.map(p => ({ text: p.value, changed: p.added || p.removed }));
  // 去掉首尾空白后，每个规范化空格对应原文中完整的一组空格、换行或制表符。
  const spaces = original.trim().match(/\s+/g) ?? [];
  let cursor = 0;
  return [
    { text: original.slice(0, original.length - original.trimStart().length), changed: false },
    ...parts.map(p => ({
      text: p.value.replace(/ /g, () => spaces[cursor++]),
      changed: p.added || p.removed
    })),
    { text: original.slice(original.trimEnd().length), changed: false }
  ];
}

export function scope(zh: boolean, normalize: boolean) {
  const spaces = normalize ? (zh ? '忽略首尾空格并合并连续空白。' : 'Surrounding and repeated whitespace normalized.')
    : (zh ? '保留正文空白差异。' : 'Whitespace differences included.');
  return spaces + (zh ? '忽略空行，只比正文。PDF 按文字层顺序，Word 按段落（含表格）。图片、印章、版式、批注及 Word 页眉页脚不在范围内。换行和移位可能表现为增删，请对照原件。'
    : ' Blank lines ignored. PDF text layer and Word body paragraphs (including tables) only. Excludes images, seals, layout, comments and Word headers/footers. Reflow or moves may appear as additions and deletions.');
}

/** 将整批文件生成无脚本、无远程资源的 HTML 副本。文件名和文档片段均按纯文字转义。 */
export function htmlReport({ order, docs, results, normalize }: Batch, zh: boolean) {
  const title = zh ? '文档比对报告' : 'Document comparison';
  const base = docs[0];
  const label = (index: number) => (order?.[index] ?? index + 1) + '. ' + escapeMarkup(docs[index].name);
  const sections = results.map((result, index) => {
    const other = docs[index + 1];
    function cell(change: Change, left: boolean) {
      const id = left ? change.before : change.after;
      if (id === undefined) return '<td>—</td>';
      const doc = left ? base : other;
      const block = doc.blocks[id];
      const tag = left ? 'del' : 'ins';
      const markup = passageParts(change, block.text, left, normalize).map(part => {
        const value = escapeMarkup(part.text);
        return part.changed ? '<' + tag + '>' + value + '</' + tag + '>' : value;
      }).join('');
      return '<td><small>' + citation(doc, block, zh) + '</small>' + markup + '</td>';
    }
    const changes = result.changes.map(item => '<tr><th>' + names[item.type][zh ? 0 : 1] +
      (item.uncertain ? (zh ? ' · 需复核' : ' · Review') : '') + '</th>' + cell(item, true) + cell(item, false) + '</tr>');
    return '<h2>' + label(index + 1) + '</h2><p>' + (zh ? '相同文字单元：' : 'Unchanged units: ') + result.equal +
      (zh ? ' · 差异：' : ' · Differences: ') + result.changes.length + '</p>' +
      (changes.length ? '<table><thead><tr><th>' + (zh ? '变化' : 'Type') + '</th><th>' + label(0) + '</th><th>' +
        label(index + 1) + '</th></tr></thead><tbody>' + changes.join('') + '</tbody></table>' :
        '<p>' + (zh ? '已读取的正文未见差异。' : 'No changes in the extracted text.') + '</p>');
  });
  const notes = docs.flatMap((doc, i) => warnings(doc, zh).map(note => '<p>' + label(i) + ' · ' + escapeMarkup(note) + '</p>'));
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{max-width:1100px;margin:2em auto;padding:0 1em;font:16px/1.6 system-ui;color:#18263b;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{padding:10px;vertical-align:top;text-align:left;border:1px solid #ced8e6}
th{background:#f0f5fa}th:first-child{width:15%}td{white-space:pre-wrap}small{display:block;color:#43546c;margin-bottom:6px}
ins{background:#dcfce7;color:#14532d}del{background:#ffe4e6;color:#881337}tr{break-inside:avoid}</style></head>
<body><h1>${title}</h1><p>${zh ? '基准：' : 'Reference: '}${label(0)}</p><p>${scope(zh, normalize)}</p>
${notes.join('')}${sections.join('')}</body></html>`;
}
