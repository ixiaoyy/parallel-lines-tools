import type { DocumentText } from '../../../../features/documents/source';
import { warnings } from '../../../../features/documents/references';
import { escapeMarkup } from '../../../../utils/string';

import { location, type Segment } from '../../../../features/documents/segments';

export const maxRequirements = 40;
export const maxJobLength = 20000;
export const maxEvidence = 5;
export interface Requirement { line: number; text: string }
export const states = ['unreviewed','supported','partial','missing'] as const;
export type Status = typeof states[number];
export interface Review { status: Status; sources: number[] }

const vocabulary = [
  'JavaScript','TypeScript','Node.js','Python','Java','C++','C#','.NET','Go','Rust','SQL','MySQL',
  'PostgreSQL','Redis','Docker','Kubernetes','Linux','Git','React','Vue','Angular','HTML','CSS',
  'FastAPI','Spring Boot','Excel','数据分析','项目管理','客户沟通','财务分析','测试自动化','用户研究','需求分析'
];
const labels: Record<Status, [string,string]> = {
  unreviewed: ['待核对','Unreviewed'], supported: ['有原文支持','Evidence found'],
  partial: ['部分支持','Partial evidence'], missing: ['尚未体现','Not evidenced']
};
export const statusLabel = (status: Status, zh: boolean) => labels[status][zh ? 0 : 1];

/** 保留粘贴的岗位行号，不暗中采纳猜测的硬性或加分条件。 */
export function requirements(text: string): Requirement[] | null {
  if (text.length > maxJobLength) return null;
  const rows = text.split(/\r\n?|\n/).map((row,i) => ({line:i+1,text:row.trim()})).filter(row => !!row.text);
  return rows.length && rows.length <= maxRequirements ? rows : null;
}

function normal(text: string) { return text.normalize('NFKC').toLowerCase(); }

function searchTerm(term: string) {
  const value = normal(term);
  const literal = value.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
  // 单个 + 常用来连接技术栈；连续的 ++ 和 # 仍属于词内，不能把 C++、C# 当成 C。
  return new RegExp(/^[a-z0-9+#.]+(?:[ \t]+[a-z0-9+#.]+)*$/.test(value)
    ? '(^|[^a-z0-9_+#]|[^+]\\+)' + literal + '(?=$|[^a-z0-9_+#]|\\+(?!\\+))'
    : literal, 'u');
}

/** 术语仅是查找建议。命中同义写法、年限或岗位级别不由程序认定。 */
export function suggest(requirement: string) {
  const text = normal(requirement);
  return vocabulary.filter(term => searchTerm(term).test(text)).slice(0,8);
}

/** 按查找时的大小写和全半角规则去重，保留首次拼写，避免同一词多次影响原文排序。 */
export function terms(text: string) {
  const unique = new Map<string, string>();
  for (const word of text.split(/[,，、\n]/)) {
    const term = word.trim();
    if (!term || term.length > 80) continue;
    const key = normal(term);
    if (!unique.has(key)) unique.set(key, term);
    if (unique.size === 8) break;
  }
  return [...unique.values()];
}

/** 返回真实原文索引和命中词；不同条件可能在不同段落，绝不自动判为满足。 */
export function locate(blocks: Pick<Segment, 'text'>[], words: string[]) {
  if (!words.length) return [];
  const patterns = words.map(word => ({word,regex:searchTerm(word)}));
  return blocks.flatMap((block, index) => {
    const text = normal(block.text);
    const hits = patterns.filter(item => item.regex.test(text)).map(item => item.word);
    return hits.length ? [{index,hits}] : [];
  }).sort((a,b) => b.hits.length - a.hits.length || a.index - b.index);
}

/** 只有用户确认的原文可支撑判断，删除依据后必须重新核对。 */
export function mayMark(status: Status, sources: number[]) {
  return (status !== 'supported' && status !== 'partial') || !!sources.length;
}

/** 只保留已核对的摘录及位置，不附带可能含联系方式的简历文件名，不给录用或适岗分。 */
export function report(doc: DocumentText, segments: Segment[], rows: Requirement[], reviews: ReadonlyMap<number, Review>, zh: boolean) {
  const label = (cn: string, en: string) => zh ? cn : en;
  const title = label('简历与岗位自查','Resume and role self-check');
  const reviewed = rows.filter(r => (reviews.get(r.line)?.status ?? 'unreviewed') !== 'unreviewed').length;
  const body = rows.map(row => {
    const choice = reviews.get(row.line);
    const state = choice?.status ?? 'unreviewed';
    const sources = choice && state !== 'unreviewed' ? choice.sources.map(id => {
      const segment = segments[id];
      return '<blockquote><small>' + escapeMarkup(location(doc, segment, zh)) + '</small><p>' +
        escapeMarkup(segment.text) + '</p></blockquote>';
    }).join('') : '';
    return '<section><h2>' + label('岗位行 ', 'Requirement line ') + row.line + ' · ' + statusLabel(state,zh) +
      '</h2><p>' + escapeMarkup(row.text) + '</p>' + sources + '</section>';
  }).join('');
  return '<!doctype html><html lang="' + (zh ? 'zh-CN' : 'en') + '"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'">' +
    '<title>' + title + '</title><style>body{font:16px/1.65 system-ui;max-width:800px;margin:32px auto;padding:0 22px;color:#17283f}' +
    'p{white-space:pre-wrap;overflow-wrap:anywhere} section{border-top:1px solid #dce3eb;margin-top:24px}blockquote{margin:12px 0;background:#f1f5f9;padding:10px 18px}small{color:#465b75}</style></head>' +
    '<body><h1>' + title + '</h1><p>' + label('已核对 ', 'Reviewed ') + reviewed + ' / ' + rows.length +
    label(' 条。未体现只指本次正文未找到依据，不推断实际能力。此报告用于求职自查，不是招聘决定。',' requirements. No evidence means none was identified in this source. This is a self-check, not an employment decision.') +
    '</p>' + warnings(doc,zh).map(note => '<p>' + escapeMarkup(note) + '</p>').join('') + body + '</body></html>';
}
