export const modes = ['json', 'jsonl', 'text'] as const;
export type Mode = typeof modes[number];
export const limits = { characters: 1_000_000, fields: 8, rows: 20_000, output: 4_000_000 };
export const orderKeys = ['订单号', '订单编号', 'orderId', 'order_id', 'orderNo', 'order_no'];
const presetKeys = { order: '订单号', phone: '手机号', name: '姓名', email: '邮箱', id: '编号', amount: '金额', camel: 'orderId', snake: 'order_id' } as const;
// 即使只选一列，也要识别相邻的已登记标签，防止前一列空值吞掉后一列。
export const textLabels = [...Object.values(presetKeys), ...orderKeys];

export interface Rule {
  field: string;
  parts: string[];
  keys: string[];
}

/** 只接受字段名和点分路径，不执行脚本或用户提供的正则。订单号预设透明列出别名。 */
export function parseRules(text: string, mode: Mode): Rule[] | null {
  const fields = text.split(/[,，、\n]/).map(s => s.trim());
  if (fields.length > limits.fields || new Set(fields).size !== fields.length) return null;
  const result: Rule[] = [];
  for (const field of fields) {
    const parts = field.split('.');
    if (!field || field.length > 100 || (mode === 'text' && parts.length !== 1) ||
        parts.some(part => !/^[\p{L}\p{N}_$-]+$/u.test(part))) return null;
    const last = parts[parts.length - 1];
    result.push({ field, parts, keys: last === '订单号' ? orderKeys : [last] });
  }
  return result;
}

/** 工作台只携带已知类型和字段代号。未知协议不能半应用，更不能把片段当作原文。 */
export function initialPreset(hash: string) {
  const manual = { mode: 'json' as Mode, fields: '', desk: false, invalid: false };
  if (!hash.startsWith('#desk-fields-')) return manual;
  const invalid = { ...manual, invalid: true };
  const prefix = '#desk-fields-v1?';
  if (!hash.startsWith(prefix) || hash.length > 160) return invalid;
  const params = new URLSearchParams(hash.slice(prefix.length));
  const mode = modes.find(item => item === params.get('mode'));
  const keys = params.get('fields')?.split(',');
  if (!mode || [...params].length !== 2 || !keys || new Set(keys).size !== keys.length) return invalid;
  if (keys.length === 1 && keys[0] === 'manual') return { ...manual, mode, desk: true };
  if (keys.some(k => !Object.hasOwn(presetKeys, k))) return invalid;
  return { mode, fields: keys.map(k => presetKeys[k as keyof typeof presetKeys]).join(', '), desk: true, invalid: false };
}

/** 生成与当前第一条规则一致的输入样例，不替换用户原文。 */
export function sample(rule: Rule, mode: Mode) {
  const key = rule.keys.length > 1 ? 'orderId' : rule.field;
  if (mode === 'text') return key + ': A-001';
  let value: unknown = 'A-001';
  for (let i = rule.parts.length - 1; i >= 0; i--) {
    const name = rule.parts[i] === '订单号' && i === rule.parts.length - 1 ? 'orderId' : rule.parts[i];
    value = { [name]: value };
  }
  return JSON.stringify(value);
}
