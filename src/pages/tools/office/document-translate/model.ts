import type { DocumentText } from '../../../../features/documents/source';
import { warnings } from '../../../../features/documents/references';

import { batchLimit, textBudget, safeText, location, type Segment } from '../../../../features/documents/segments';
export { batchLimit, segmentsOf, safeText, location } from '../../../../features/documents/segments';

export const languages = { zh: '简体中文', en: 'English', ja: '日本語', ko: '한국어', fr: 'Français', de: 'Deutsch', es: 'Español' } as const;
export type Language = keyof typeof languages;
export type Draft = { text: string; reviewed: boolean };
export type Drafts = ReadonlyMap<number, Draft>;
const encoder = new TextEncoder();
export const replyLimit = 10000;

/** 只发送选中正文和本地编号，不含文件名、位置、未选段落或账号数据。 */
export function packet(language: Language, selected: Segment[]) {
  if (!selected.length || selected.length > batchLimit) return null;
  const items = selected.map(({ id, text }) => ({ id, text }));
  if (encoder.encode(JSON.stringify(items)).length > textBudget || items.some(item => !safeText(item.text))) return null;
  return { type: 'desk-translation-v1', language, items };
}

/** 完整接收同一批的结果；缺段、多段、重复编号或无效文本整批拒绝。 */
export function parseReply(raw: string, ids: number[]) {
  if (raw.length > replyLimit) return null;
  let body: unknown;
  try { body = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1')); }
  catch { return null; }
  if (!Array.isArray(body) || body.length !== ids.length) return null;
  const out = new Map<number, Draft>();
  for (const item of body) {
    if (!item || typeof item !== 'object' || Object.keys(item).length !== 2 ||
      !ids.includes(item.id) || out.has(item.id) || typeof item.text !== 'string' ||
      !safeText(item.text) || item.text.length > 3600) return null;
    out.set(item.id, { text: item.text.trim(), reviewed: false });
  }
  return out;
}

/** 原文、译文只作为 Markdown 字面文本，不能形成链接、图片、HTML 或公式块。 */
export const literal = (text: string) => text.trim().split(/\r\n?|\n/).map(line =>
  line.trim().replace(/[!-/:-@[-\x60{-~]/g, c => '\\' + c)).join('  \n');

/** 只导出已核对的译文；文首声明覆盖率，并标出连续未导出的原文位置。 */
export function exportText(doc: DocumentText, segments: Segment[], drafts: Drafts, language: Language, bilingual: boolean, zh: boolean,
  progress?: { scope?: string; failed: ReadonlySet<number> }) {
  const count = segments.filter(s => drafts.get(s.id)?.reviewed).length;
  if (!count) throw new Error('noReviewedTranslation');
  const out = [
    '# ' + (zh ? '文档译文核对稿' : 'Reviewed translation draft'),
    (zh ? '原件：' : 'Source: ') + literal(doc.name),
    (zh ? '目标语言：' : 'Target language: ') + languages[language],
    ...(progress?.scope ? [literal(progress.scope)] : []),
    (zh ? '已核对并导出 ' : 'Reviewed and exported: ') + count + ' / ' + segments.length +
      (zh ? ' 段。未核对段落不包含在本副本中。' : ' segments. Unreviewed segments are omitted.'),
    ...(zh ? ['保留原文引用；此副本不还原页眉、印章、图片或原件分页。'] : ['Source references are retained. Original pagination, headers, images and stamps are not reproduced.']),
    ...warnings(doc, zh).map(literal)
  ];
  if (progress) {
    const unanswered = segments.filter(s => progress.failed.has(s.id) && !drafts.get(s.id)?.text.trim());
    const retained = segments.filter(s => progress.failed.has(s.id) && drafts.get(s.id)?.text.trim());
    const unreviewed = segments.filter(s => drafts.get(s.id)?.text.trim() && !drafts.get(s.id)?.reviewed).length;
    const untranslated = segments.length - count - unreviewed - unanswered.length;
    out.push(zh ? '未译 ' + untranslated + ' 段 · 未核对 ' + unreviewed + ' 段 · 未带回译文 ' + unanswered.length + ' 段' :
      untranslated + ' untranslated · ' + unreviewed + ' unreviewed · ' + unanswered.length + ' without a returned translation');
    if (unanswered.length) out.push((zh ? '未带回译文的位置：' : 'No translation returned for: ') +
      unanswered.map(s => literal(location(doc, s, zh))).join(' · '));
    if (retained.length) out.push((zh ? '未带回新译文、保留此前版本的位置：' : 'Previous translation retained for: ') +
      retained.map(s => literal(location(doc, s, zh))).join(' · '));
  }
  let omitted = 0;
  for (const seg of segments) {
    const draft = drafts.get(seg.id);
    if (!draft?.reviewed) { omitted++; continue; }
    if (omitted) out.push(zh ? '中间略去 ' + omitted + ' 个未核对段落。' : omitted + ' unreviewed segments omitted.');
    omitted = 0;
    out.push('## ' + literal(location(doc, seg, zh)));
    if (bilingual) out.push((zh ? '原文：' : 'Original: ') + literal(seg.text));
    out.push((bilingual ? (zh ? '译文：' : 'Translation: ') : '') + literal(draft.text));
  }
  if (omitted) out.push(zh ? '文末略去 ' + omitted + ' 个未核对段落。' : omitted + ' unreviewed segments omitted at end.');
  return out.join('\n\n');
}
