import type { Block, DocumentText } from './source';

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
  if (doc.hiddenText) notes.push(zh ? '已略过在 Word 正文中直接标记为隐藏的文字。' : 'Text explicitly marked as hidden in the Word body was omitted.');
  if (doc.graphics) notes.push(zh ? '图形、图片或嵌入对象未参与比对。' : 'Drawings, images or embedded objects were not compared.');
  return notes;
}
