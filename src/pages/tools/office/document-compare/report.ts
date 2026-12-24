import { escapeMarkup } from 'utils/string';
import type { Block, DocumentText } from '../../../../features/documents/source';
import type { Change, Comparison } from './compare';

export type Batch = { docs: DocumentText[]; results: Comparison[]; normalize: boolean };

/** PDF 引用文字层的页与提取行，Word 引用正文段落；空段不会压缩后续编号。 */
export function citation(doc: DocumentText, block: Block, zh: boolean) {
  if (doc.format === 'pdf') return zh ? '第 ' + block.page + ' 页 · 文字行 ' + block.line : 'Page ' + block.page + ' · text line ' + block.line;
  if (doc.format === 'docx') return zh ? '正文段落 ' + block.line : 'Paragraph ' + block.line;
  return zh ? '第 ' + block.line + ' 行' : 'Line ' + block.line;
}

/** 读取疑点同时出现在界面和报告中。纯文字没有差异不能推断两份原件相同。 */
export function warnings(doc: DocumentText, zh: boolean) {
  const notes: string[] = [];
  if (doc.emptyPages.length) notes.push((zh ? '未读到文字，可能为空白页或扫描页：' : 'No text, possibly scans or blank pages: ') + doc.emptyPages.join(', '));
  if (doc.uncertainPages.length) notes.push((zh ? '字符可能不完整，请核对原页：' : 'Uncertain characters on pages: ') + doc.uncertainPages.join(', '));
  if (doc.revisions) notes.push(zh ? '检测到修订，按保留插入、略去删除的正文核对。' : 'Revisions found. Insertions kept; deletions omitted.');
  if (doc.graphics) notes.push(zh ? '图形、图片或嵌入对象未参与比对。' : 'Drawings, images or embedded objects were not compared.');
  return notes;
}

export const names = {
  edit: ['修改候选', 'Possible edit'],
  delete: ['删除', 'Removed'],
  add: ['新增', 'Added']
};

export function scope(zh: boolean, normalize: boolean) {
  const spaces = normalize ? (zh ? '忽略首尾空格并合并连续空白。' : 'Surrounding and repeated whitespace normalized.')
    : (zh ? '保留正文空白差异。' : 'Whitespace differences included.');
  return spaces + (zh ? '忽略空行，只比正文。PDF 按文字层顺序，Word 按段落（含表格）。图片、印章、版式、批注及 Word 页眉页脚不在范围内。换行和移位可能表现为增删，请对照原件。'
    : ' Blank lines ignored. PDF text layer and Word body paragraphs (including tables) only. Excludes images, seals, layout, comments and Word headers/footers. Reflow or moves may appear as additions and deletions.');
}

/** 将整批文件生成无脚本、无远程资源的 HTML 副本。文件名和文档片段均按纯文字转义。 */
export function htmlReport({ docs, results, normalize }: Batch, zh: boolean) {
  const title = zh ? '文档比对报告' : 'Document comparison';
  const base = docs[0];
  const label = (index: number) => (index + 1) + '. ' + escapeMarkup(docs[index].name);
  const sections = results.map((result, index) => {
    const other = docs[index + 1];
    function cell(change: Change, left: boolean) {
      const id = left ? change.before : change.after;
      if (id === undefined) return '<td>—</td>';
      const doc = left ? base : other;
      const block = doc.blocks[id];
      const tag = left ? 'del' : 'ins';
      const markup = change.parts ? change.parts.filter(part => left ? !part.added : !part.removed)
        .map(part => part.added || part.removed ? '<' + tag + '>' + escapeMarkup(part.value) + '</' + tag + '>'
          : escapeMarkup(part.value)).join('') : '<' + tag + '>' + escapeMarkup(block.text) + '</' + tag + '>';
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
