import type { DocumentText } from '../../../../features/documents/source';
import { location, batchLimit, textBudget, safeText, type Segment } from '../../../../features/documents/segments';
import { warnings } from '../../../../features/documents/references';
import { escapeMarkup } from '../../../../utils/string';

export type Mode = 'summary' | 'outline';
export type Point = { title: string; text: string; refs: number[] };
export type Group = { ids: number[]; points: Point[] };
export type Payload = NonNullable<ReturnType<typeof packet>>;

/** 只传选中段落的正文字面量和本机编号。文件名和原文位置留在本机。 */
export function packet(mode: Mode, selected: Segment[]) {
  if (!selected.length || selected.length > batchLimit) return null;
  const items = selected.map(({ id, text }) => ({ id, text }));
  if (items.some(item => !safeText(item.text)) || new TextEncoder().encode(JSON.stringify(items)).length > textBudget) return null;
  return { type: 'desk-study-v1', mode, items };
}

/** 从第一个未处理段开始准备一批，按原文顺序取到上限。不会因此发请求。 */
export function nextBatch(segments: Segment[], done: ReadonlySet<number>, mode: Mode, from = 0) {
  const selected: Segment[] = [];
  for (let i = from; i < segments.length; i++) {
    const segment = segments[i];
    if (done.has(segment.id) || !safeText(segment.text)) continue;
    if (!packet(mode, [...selected, segment])) break;
    selected.push(segment);
  }
  return selected;
}

/** 允许完整的空数组（无可提炼要点）；其他回复要求每条有本批内的真实引用。 */
export function parseReply(raw: string, data: Payload): Group | null {
  if (raw.length > 9000) return null;
  let value: unknown;
  try { value = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1')); }
  catch { return null; }
  if (!Array.isArray(value) || value.length > 8) return null;
  const ids = data.items.map(item => item.id);
  const points: Point[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Object.keys(item).length !== 3 ||
        typeof item.title !== 'string' || item.title.length > 120 || !safeText(item.title) ||
        typeof item.text !== 'string' || item.text.length > 900 || !safeText(item.text) ||
        !Array.isArray(item.refs) || !item.refs.length || new Set(item.refs).size !== item.refs.length ||
        item.refs.some((id: unknown) => typeof id !== 'number' || !ids.includes(id))) return null;
    points.push({ title: item.title.trim(), text: item.text.trim(), refs: item.refs });
  }
  return { ids, points };
}

export function orderedGroups(groups: Group[]) {
  return [...groups].sort((a, b) => Math.min(...a.ids) - Math.min(...b.ids));
}

/** 单文件静态笔记，仅含已核对要点及其具体原文，无外链或脚本。 */
export function report(doc: DocumentText, segments: Segment[], groups: Group[], reviewed: ReadonlySet<string>, mode: Mode, zh: boolean) {
  const title = mode === 'summary' ? (zh ? '文档总结' : 'Document summary') : (zh ? '学习提纲' : 'Study outline');
  const locate = (id: number) => escapeMarkup(location(doc, segments[id - 1], zh));
  const seen = new Set<number>();
  const sent = new Set(groups.flatMap(group => group.ids));
  // 核对标记仍按原批首段和原要点序号取。批次可能交错，成品的排序和标题只看实际采用的引文。
  const cited = groups.flatMap(group => {
    const points = group.points.filter((_, i) => reviewed.has(group.ids[0] + ':' + i));
    return points.length ? [{ ids: points.flatMap(point => point.refs), points }] : [];
  });
  let included = 0;
  const body = orderedGroups(cited).map(group => {
    const rows = group.points.map(point => {
      included++;
      point.refs.forEach(ref => seen.add(ref));
      const refs = point.refs.map(id => '<a href="#s-' + id + '">' + locate(id) + '</a>').join(' · ');
      return '<li><h3>' + escapeMarkup(point.title) + '</h3><p>' + escapeMarkup(point.text) + '</p><small>' + refs + '</small></li>';
    });
    return '<section><h2>' + locate(Math.min(...group.ids)) + '</h2><ol>' + rows.join('') + '</ol></section>';
  }).join('');
  return '<!doctype html><html lang="' + (zh ? 'zh-CN' : 'en') +
    '"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'">' +
    '<title>' + title + '</title><style>body{font:16px/1.65 system-ui;max-width:780px;margin:32px auto;padding:0 20px;color:#17283f}' +
    'small{color:#365777}p,blockquote{white-space:pre-wrap;overflow-wrap:anywhere}ol{padding-left:22px}section{border-top:1px solid #dae2eb;margin-top:24px}blockquote{margin:8px 0;padding:12px;background:#f0f4f8}</style>' +
    '<body><h1>' + title + '</h1><p>' + escapeMarkup(doc.name) + '</p><p>' +
    (zh ? '已处理 ' : 'Processed ') + sent.size + ' / ' + segments.length +
    (zh ? ' 段；已核对要点 ' : ' segments; reviewed points: ') + included +
    (zh ? ' 条，引用 ' : '; cited segments: ') + seen.size + '。' +
    (zh ? '按批次整理；未处理段落和未核对要点不在本报告中。' : 'Organized by batch. Unprocessed segments and unreviewed points are excluded.') + '</p>' +
    warnings(doc, zh).map(note => '<p>' + escapeMarkup(note) + '</p>').join('') + body +
    '<section><h2>' + (zh ? '引用原文' : 'Cited source') + '</h2>' +
    [...seen].sort((a,b) => a - b).map(id => '<h3 id="s-' + id + '">' + locate(id) + '</h3><blockquote>' +
      escapeMarkup(segments[id - 1].text) + '</blockquote>').join('') + '</section></body></html>';
}
