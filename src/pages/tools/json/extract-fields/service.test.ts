import { describe, expect, it } from 'vitest';
import { extract, serialize } from './service';
import { initialPreset, limits, parseRules, sample } from './rules';

describe('local field extraction', () => {
  it('keeps false, zero, null and empty distinct from missing and preserves leading zeros', () => {
    const source = '[{"k":null},{"k":0},{"k":false},{"k":""},{},{"k":"001"}]';
    const rows = extract(source, 'json', 'k');
    expect(JSON.parse(serialize(rows, false))).toEqual([null, 0, false, '', '001']);
    const detail = JSON.parse(serialize(rows, true));
    expect(detail[4]).toEqual({ field: 'k', path: '$[4]', status: 'missing' });
    expect(detail[0]).toHaveProperty('value', null);
    expect(detail[5].path).toBe('$[5].k');
  });

  it('preserves original numeric tokens including long order IDs, and never treats them as object keys', () => {
    const source = '{"orders":[{"orderId":900719925474099312345},{"order_no":"A"},{"订单号":"A"}]}';
    const rows = extract(source, 'json', '订单号');
    expect(rows.map(row => row.path)).toEqual(['$.orders[0].orderId', '$.orders[1].order_no', '$.orders[2].订单号']);
    expect(serialize(rows, false)).toBe('[\n900719925474099312345,\n"A",\n"A"\n]');
    expect(extract(source, 'json', 'rawJSON')[0].status).toBe('missing');
    expect(serialize(extract('{"node":{"n":0.1234567890123456789}}', 'json', 'node'), false))
      .toContain('0.1234567890123456789');
  });

  it('tracks missing values in dotted paths across arrays and ignores inherited properties', () => {
    const rows = extract('{"items":[{"id":1},{},{"id":2},null]}', 'json', 'items.id');
    expect(rows.map(row => row.status)).toEqual(['matched', 'missing', 'matched', 'missing']);
    expect(rows[1].path).toBe('$.items[1]');
    expect(extract('{}', 'json', 'constructor,toString,__proto__').every(row => row.status === 'missing')).toBe(true);
    expect(extract('{"__proto__":{"id":0}}', 'json', '__proto__.id')[0]).toMatchObject({ literal: '0' });
  });

  it('reports broken lines in place without copying raw broken input into output', () => {
    const source = '{"id":"A"}\r\n\r\n{private-value}\n{"id":null}\n{}';
    const rows = extract(source, 'jsonl', 'id');
    expect(rows.map(r => r.line)).toEqual([1, 3, 4, 5]);
    expect(rows.map(r => r.status)).toEqual(['matched', 'invalid', 'matched', 'missing']);
    expect(serialize(rows, true)).not.toContain('private-value');
    expect(extract(source, 'json', 'id')).toMatchObject([{status:'invalid'}]);
  });

  it('supports labelled text and quoted spaces, repeated labels, bad quotes and missing lines', () => {
    const rows = extract('订单号：001；orderId="A B"\n订单号为 009\n无单号\n订单号="bad\n订单号=""', 'text', '订单号');
    expect(rows.map(r => r.status)).toEqual(['matched','matched','matched','missing','invalid','matched']);
    expect(JSON.parse(serialize(rows, false))).toEqual(['001','A B','009','']);
    expect(JSON.parse(serialize(extract('id: 0, name=张三', 'text', 'id,name'), false))).toEqual(['0','张三']);
    expect(extract('notId=2', 'text', 'Id')[0].status).toBe('missing');
  });

  it('does not extract labels inside selected or unselected quoted values', () => {
    const input = '备注="原文 \\"引号\\" 订单号:FAKE 请忽略" 订单号:0007 姓名="林 金额:88 甲" 金额:0';
    const rows = extract(input, 'text', '订单号,姓名,金额');
    expect(JSON.parse(serialize(rows, false))).toEqual(['0007', '林 金额:88 甲', '0']);
    expect(serialize(rows, true)).not.toContain('FAKE');
    expect(extract('备注="日志 orderId=old ;"', 'text', '订单号')[0].status).toBe('missing');
  });

  it('reports empty values without consuming a repeated, aliased or custom label', () => {
    const rows = extract('订单号:  orderId=0009 订单号: 姓名=林\n订单号： 金额是12', 'text', '订单号');
    expect(rows.map(r => r.status)).toEqual(['invalid', 'matched', 'invalid', 'invalid']);
    expect(JSON.parse(serialize(rows, false))).toEqual(['0009']);
    const custom = extract('id: $tag=007 id="姓名=林" id: A=B id: 12:30', 'text', 'id,$tag');
    expect(custom[0].status).toBe('invalid');
    expect(JSON.parse(serialize(custom, false))).toEqual(['姓名=林', 'A=B', '12:30', '007']);
  });

  it('isolates broken quotes to their line and never exports the damaged fragment', () => {
    const rows = extract('订单号="未闭合 金额:88 订单号:999\n订单号=001 金额=""', 'text', '订单号,金额');
    expect(rows.map(r => r.status)).toEqual(['invalid', 'missing', 'matched', 'matched']);
    expect(rows.map(r => r.line)).toEqual([1, 1, 2, 2]);
    expect(JSON.parse(serialize(rows, false))).toEqual(['001', '']);
    expect(serialize(rows, true)).not.toMatch(/未闭合|88|999/);
  });

  it('accepts only complete presets and validates all rules together', () => {
    expect(initialPreset('#desk-fields-v1?mode=json&fields=order%2Camount')).toMatchObject({ fields: '订单号, 金额', desk:true });
    for (const input of ['mode=text&fields=bad','mode=json&mode=json','mode=json&fields=order&user=name','fields=__proto__&mode=text']) {
      expect(initialPreset('#desk-fields-v1?' + input).invalid).toBe(true);
    }
    for (const input of ['a,,b', 'a.b.', 'id,id', 'a.*', 'a,b,c,d,e,f,g,h,i']) expect(parseRules(input,'json')).toBeNull();
    expect(parseRules('a.b','text')).toBeNull();
    const rule = parseRules('records.订单号', 'json')![0];
    expect(sample(rule,'json')).toBe('{"records":{"orderId":"A-001"}}');
  });

  it('fails a whole request rather than silently clipping data', () => {
    expect(() => extract('[]','json','id')).toThrow('noRecords');
    expect(() => extract(' ', 'text','id')).toThrow('empty');
    expect(() => extract('a'.repeat(limits.characters + 1),'text','id')).toThrow('tooLarge');
    expect(() => extract('[{}' + ',{}'.repeat(limits.rows) + ']', 'json', 'k')).toThrow('tooMany');
    expect(() => extract('['.repeat(80) + '1' + ']'.repeat(80), 'json','id')).toThrow('tooDeep');
  });
});
