import { limits, parseRules, textLabels, type Mode, type Rule } from './rules';

export type ExtractionRow = {
  line?: number;
  path?: string;
  field?: string;
} & (
  | { status: 'matched'; literal: string }
  | { status: 'missing' | 'invalid' }
);
export type Problem = 'empty' | 'rules' | 'tooLarge' | 'tooDeep' | 'precision' | 'tooMany' | 'noRecords';
export class ExtractionError extends Error {
  constructor(readonly code: Problem) { super(code); }
}

const json = JSON as JSON & {
  rawJSON?: (source: string) => unknown;
  isRawJSON?: (value: unknown) => boolean;
};

/** 严格解析一个完整值。支持原始数字的运行时保留长订单号字面量，否则拒绝不安全整数。 */
export function parseValue(text: string) {
  return JSON.parse(text, (_key, value: unknown, context?: { source?: string }) => {
    if (typeof value !== 'number') return value;
    if (json.rawJSON && context?.source) return json.rawJSON(context.source);
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new ExtractionError('precision');
    }
    return value;
  }) as unknown;
}

/** 实际键名中有点号时用引号标示，防止与真正的层级路径混淆。 */
export function childPath(base: string, key: string) {
  return base + (/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']');
}

/** 与提取器共用原始数字识别，不能把长编号对象误当带子字段的普通记录。 */
export const rawNumber = (value: unknown) => json.isRawJSON?.(value) === true;

type Emit = (row: ExtractionRow) => void;

/** 单字段递归找同名键，点分路径从每条记录起算。数组按顺序展开，路径中的缺项逐条标明。 */
function queryRecord(record: unknown, root: string, line: number | undefined, rule: Rule, emit: Emit) {
  const { field, parts, keys } = rule;
  const recursive = parts.length === 1;
  let found = false;
  const missing = (path: string) => emit({ field, line, path, status: 'missing' });
  function visit(node: unknown, path: string, step: number, depth: number) {
    if (depth > 64) throw new ExtractionError('tooDeep');
    if (Array.isArray(node)) {
      if (!node.length && !recursive) missing(path);
      node.forEach((item, i) => visit(item, path + '[' + i + ']', step, depth + 1));
      return;
    }
    if (node === null || typeof node !== 'object' || json.isRawJSON?.(node)) {
      if (!recursive) missing(path);
      return;
    }
    if (step < parts.length - 1) {
      const key = parts[step];
      if (Object.hasOwn(node, key)) {
        visit((node as Record<string, unknown>)[key], childPath(path, key), step + 1, depth + 1);
      } else missing(path);
      return;
    }
    let matchedHere = false;
    for (const [key, value] of Object.entries(node)) {
      const next = childPath(path, key);
      if (keys.includes(key)) {
        found = matchedHere = true;
        // 在后台线程内序列化，跨线程只传合法 JSON 字面量。null、空串、零和 false 互不替代。
        emit({ line, path: next, field, status: 'matched', literal: JSON.stringify(value) });
      }
      if (recursive && value !== null && typeof value === 'object') visit(value, next, step, depth + 1);
    }
    if (!recursive && !matchedHere) missing(path);
  }
  visit(record, root, 0, 0);
  if (recursive && !found) missing(root);
}

/** 每次任务只编译一次。字段已由 parseRules 限定字符集，仍需转义其中的 $。 */
function textPatterns(rules: Rule[]) {
  const names = (keys: string[]) => keys.map(name => name.replaceAll('$', '\\$')).join('|');
  const labels = [...new Set([...textLabels, ...rules.flatMap(rule => rule.keys)])];
  const nextLabel = new RegExp('(?:' + names(labels) + ')[ \\t]*[:：=为是]', 'y');
  return rules.map(rule => ({
    field: rule.field,
    // 先遇到引号就整段跳过，不能把未选字段的引文当作新标签。
    pattern: new RegExp(
      '"|(?:^|[\\s,，;；|])(?:' + names(rule.keys) + ')(?:[ \\t]*[:：=为是][ \\t]*|[ \\t]+)', 'g'
    ),
    nextLabel,
    unquoted: /[^\s,，;；|。"]*/y
  }));
}

/** 返回双引号值的结束位置（不含），反斜杠转义不结束引文。未闭合时仅隔离本行余下内容。 */
function quoteEnd(text: string, start: number) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') return i + 1;
  }
  return text.length;
}

/** 空字段和坏引号是格式错误，显式的 "" 则是合法空字符串。 */
function readText(
  text: string, line: number, rule: ReturnType<typeof textPatterns>[number], emit: Emit
) {
  const { field, pattern, nextLabel, unquoted } = rule;
  let found = false;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match[0] === '"') {
      pattern.lastIndex = quoteEnd(text, match.index);
      continue;
    }
    found = true;
    const start = pattern.lastIndex;
    // 「订单号: 订单号:0009」中首个值为空。保留分隔空白，让本条规则也能读到下一项。
    nextLabel.lastIndex = start;
    if (/[ \t]$/.test(match[0]) && nextLabel.test(text)) {
      pattern.lastIndex = start - 1;
      emit({ line, field, status: 'invalid' });
      continue;
    }
    // 从值起点连续读到分隔符；半截引号或闭引号紧接其他文字时不输出残片。
    const quoted = text[start] === '"';
    unquoted.lastIndex = start;
    const end = quoted ? quoteEnd(text, start) : start + unquoted.exec(text)![0].length;
    pattern.lastIndex = end;
    const raw = text.slice(start, end);
    if (!raw || (end < text.length && !/[\s,，;；|。]/.test(text[end]))) {
      emit({ line, field, status: 'invalid' });
      continue;
    }
    let value = raw;
    if (quoted) {
      try {
        value = JSON.parse(raw);
      } catch {
        emit({ line, field, status: 'invalid' });
        continue;
      }
    }
    emit({ line, field, status: 'matched', literal: JSON.stringify(value) });
  }
  if (!found) emit({ line, field, status: 'missing' });
}

/** 一次提取使用同一个原文快照，超限整批停止。只有 JSON Lines 允许坏行与有效行并列。 */
export function extract(source: string, mode: Mode, fields: string) {
  if (source.length > limits.characters) throw new ExtractionError('tooLarge');
  if (!source.trim()) throw new ExtractionError('empty');
  const rules = parseRules(fields, mode);
  if (!rules) throw new ExtractionError('rules');
  const rows: ExtractionRow[] = [];
  let size = 0;
  function emit(row: ExtractionRow) {
    size += 80 + (row.field?.length ?? 0) + (row.path?.length ?? 0) +
      (row.status === 'matched' ? row.literal.length : 0);
    if (rows.length >= limits.rows || size > limits.output) throw new ExtractionError('tooMany');
    rows.push(row);
  }

  // 整份 JSON 作为一条输入；JSON Lines 则在坏行处保留行号，继续读取下一行。
  const readJson = (text: string, line?: number) => {
    let parsed: unknown;
    try {
      parsed = parseValue(text);
    } catch (error) {
      if (error instanceof RangeError) throw new ExtractionError('tooDeep');
      if (!(error instanceof SyntaxError)) throw error;
      const location = /line (\d+)/.exec(error.message);
      emit({ status: 'invalid', line: line ?? (location ? Number(location[1]) : undefined) });
      return;
    }
    if (Array.isArray(parsed)) {
      if (!parsed.length && line !== undefined) {
        for (const rule of rules) emit({ line, path: '$', field: rule.field, status: 'missing' });
      }
      parsed.forEach((record, index) => {
        for (const rule of rules) queryRecord(record, '$[' + index + ']', line, rule, emit);
      });
    } else {
      for (const rule of rules) queryRecord(parsed, '$', line, rule, emit);
    }
  };

  if (mode === 'json') readJson(source);
  else {
    const patterns = mode === 'text' ? textPatterns(rules) : null;
    source.split(/\r\n?|\n/).forEach((text, index) => {
      if (!text.trim()) return;
      if (patterns) patterns.forEach(pattern => readText(text, index + 1, pattern, emit));
      else readJson(text, index + 1);
    });
  }
  if (!rows.length) throw new ExtractionError('noRecords');
  return rows;
}

/** 复制时只给成功值，下载时另保留定位、缺失和失败。literal 始终来自上面的 JSON 序列化。 */
export function serialize(rows: ExtractionRow[], detail: boolean): string {
  const items: string[] = [];
  for (const row of rows) {
    if (row.status !== 'matched') {
      if (detail) items.push(JSON.stringify(row));
      continue;
    }
    const { literal, ...metadata } = row;
    items.push(detail ? JSON.stringify(metadata).slice(0, -1) + ',"value":' + literal + '}' : literal);
  }
  return '[\n' + items.join(',\n') + '\n]';
}
