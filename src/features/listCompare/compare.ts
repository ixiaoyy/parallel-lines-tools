/** 单份名单的原文长度上限，避免一次粘贴过大的表格把页面卡住。 */
export const LIST_COMPARE_MAX_CHARS = 1_000_000;

/** 去掉空行后的条数上限。超过后要求分段，不在页面里截断。 */
export const LIST_COMPARE_MAX_ENTRIES = 20_000;

/**
 * 示例同时覆盖中文姓名、重复项、空行、首尾空格、带前导零的编号，以及英文大小写。
 * 名单 A 中的「  001」用来展示首尾空格会被清掉，中间的空行会被忽略。
 */
export const SAMPLE_LIST_A = "张三\n李四\n  001\n王五\n张三\n\nAlice\n1";
export const SAMPLE_LIST_B = "李四\n王五\n002\n赵六\n001\nalice";

export interface CompareOptions {
  dedupe: boolean;
  ignoreCase: boolean;
}

export interface ListSummary {
  /** 去掉空行并清理首尾空格后的原文，顺序与输入一致。 */
  entries: string[];
  blankLines: number;
  /** 按当前选项整理后的条目。未开启去重时与 entries 内容相同。 */
  prepared: string[];
  removedDuplicates: number;
}

export interface CompareInput extends CompareOptions {
  listA: string;
  listB: string;
}

export interface SourceLine {
  line: number;
  raw: string;
  text: string;
}

export interface Pair {
  a: SourceLine;
  b: SourceLine;
}

export interface DuplicateGroup {
  side: "A" | "B";
  items: SourceLine[];
}

export interface ComparisonTrace {
  options: CompareOptions;
  both: Pair[];
  onlyA: SourceLine[];
  onlyB: SourceLine[];
  duplicates: DuplicateGroup[];
}

export interface CompareSuccess {
  trace: ComparisonTrace;
  ok: true;
  both: string[];
  onlyA: string[];
  onlyB: string[];
  blankA: number;
  blankB: number;
  countA: number;
  countB: number;
  removedA: number;
  removedB: number;
}

export type CompareFailure =
  | { ok: false; reason: "empty"; side: "A" | "B" | "both" }
  | { ok: false; reason: "too-many"; side: "A" | "B"; count: number; limit: number }
  | { ok: false; reason: "too-large"; side: "A" | "B" };

export type CompareResult = CompareSuccess | CompareFailure;

/**
 * 只折叠英文 A–Z。中文、数字和带前导零的编号保持原样，也不做全角转换。
 * 这样「001」和「1」、「张三」和带空格的「张 三」都不会被悄悄当成同一条。
 */
export function comparisonKey(text: string, ignoreCase: boolean): string {
  if (!ignoreCase) return text;
  return text.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
}

/** 复制到剪贴板的文本。使用 CRLF，粘回 Excel 时每一条会落到单独的单元格。 */
export function toClipboardText(lines: readonly string[]): string {
  return lines.join("\r\n");
}

/** 下载文件在正文前加 UTF-8 BOM，让 Windows 记事本按中文打开。 */
export function toDownloadText(lines: readonly string[]): string {
  return `\uFEFF${toClipboardText(lines)}`;
}

/**
 * 把文本框内容整理成名单。
 * 浏览器粘贴 Excel 单列后，换行一般是 LF；这里同时接受 CRLF 和旧式 CR。
 * 末尾单独的换行是 Excel 复制时常见的结束符，不记成一条空记录。
 */
export function summarizeList(source: string, options: CompareOptions): ListSummary {
  const parsed = parseEntries(source);
  const entries = parsed.items.map(item => item.text);
  const prepared = options.dedupe
    ? [...indexLines(parsed.items, options.ignoreCase).values()].map(group => group[0].text)
    : entries.slice();
  return {
    entries, prepared, blankLines: parsed.blankLines,
    removedDuplicates: entries.length - prepared.length,
  };
}

/** 对照两份已整理名单。数据只在调用方内存中计算，不读取网络。 */
export function compareNameLists(input: CompareInput): CompareResult {
  if (input.listA.length > LIST_COMPARE_MAX_CHARS) return { ok: false, reason: "too-large", side: "A" };
  if (input.listB.length > LIST_COMPARE_MAX_CHARS) return { ok: false, reason: "too-large", side: "B" };

  const options: CompareOptions = { dedupe: input.dedupe, ignoreCase: input.ignoreCase };
  const a = parseEntries(input.listA);
  const b = parseEntries(input.listB);
  for (const [side, list] of [["A", a], ["B", b]] as const) {
    if (list.items.length > LIST_COMPARE_MAX_ENTRIES) {
      return { ok: false, reason: "too-many", side, count: list.items.length, limit: LIST_COMPARE_MAX_ENTRIES };
    }
  }
  if (!a.items.length || !b.items.length) {
    return { ok: false, reason: "empty", side: a.items.length ? "B" : b.items.length ? "A" : "both" };
  }

  const trace = matchLines(a.items, b.items, options);
  const countA = trace.both.length + trace.onlyA.length;
  const countB = trace.both.length + trace.onlyB.length;
  return {
    ok: true, trace,
    both: trace.both.map(pair => pair.a.text),
    onlyA: trace.onlyA.map(item => item.text),
    onlyB: trace.onlyB.map(item => item.text),
    blankA: a.blankLines, blankB: b.blankLines,
    countA, countB,
    removedA: a.items.length - countA,
    removedB: b.items.length - countB,
  };
}

/** 把失败原因写成页面上直接展示的句子。 */
export function explainCompareFailure(failure: CompareFailure): string {
  if (failure.reason === "too-large") {
    const wan = LIST_COMPARE_MAX_CHARS / 10_000;
    return `名单 ${failure.side} 超过 ${wan} 万个字符，请分段粘贴后再核对。`;
  }
  if (failure.reason === "too-many") {
    return `名单 ${failure.side} 共有 ${failure.count} 条，单次最多核对 ${failure.limit} 条。请分段后再试。`;
  }
  if (failure.side === "both") return "名单 A 和名单 B 都还没有内容。请各输入至少一条，或点击「填入示例」。";
  return `名单 ${failure.side} 还没有可核对的内容。空行和只有空格的行会忽略，请至少输入一条。`;
}

/** 空行仍占原始行号。只为匹配和兼容 TXT 输出清理首尾空白，明细保留原文。 */
function parseEntries(source: string) {
  const lines = source.split(/\r\n|\n|\r/);
  if (lines[lines.length - 1] === "") lines.pop();
  const items: SourceLine[] = [];
  lines.forEach((raw, index) => {
    const text = raw.trim();
    if (text) items.push({ line: index + 1, raw, text });
  });
  return { items, blankLines: lines.length - items.length };
}

/** 同一键下的记录按原行序排列，去重时也不丢掉后续行的证据。 */
function indexLines(items: SourceLine[], ignoreCase: boolean) {
  const groups = new Map<string, SourceLine[]>();
  for (const item of items) {
    const key = comparisonKey(item.text, ignoreCase);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** 两侧同值的第 n 次出现互相配对；各结果沿用所属名单原序，不能按分组重新排序。 */
function matchLines(a: SourceLine[], b: SourceLine[], options: CompareOptions): ComparisonTrace {
  const left = indexLines(a, options.ignoreCase);
  const right = indexLines(b, options.ignoreCase);
  const duplicates: DuplicateGroup[] = [];
  for (const [side, groups] of [["A", left], ["B", right]] as const) {
    for (const items of groups.values()) {
      if (items.length > 1) duplicates.push({ side, items });
    }
  }

  const both: Pair[] = [];
  const onlyA: SourceLine[] = [];
  const byOccurrence = new Map<string, number>();
  const pairedB = new Set<number>();
  for (const item of a) {
    const key = comparisonKey(item.text, options.ignoreCase);
    const n = byOccurrence.get(key) ?? 0;
    if (options.dedupe && n > 0) continue;
    byOccurrence.set(key, n + 1);
    const partner = right.get(key)?.[n];
    if (partner) {
      pairedB.add(partner.line);
      both.push({ a: item, b: partner });
    } else onlyA.push(item);
  }
  const onlyB = b.filter(item => {
    if (pairedB.has(item.line)) return false;
    return !options.dedupe || right.get(comparisonKey(item.text, options.ignoreCase))?.[0] === item;
  });
  return { options, both, onlyA, onlyB, duplicates };
}
