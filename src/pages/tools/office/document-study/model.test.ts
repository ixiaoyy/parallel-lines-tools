import { describe, expect, it } from 'vitest';
import { collect } from '../../../../features/documents/source';
import { segmentsOf } from '../../../../features/documents/segments';
import { nextBatch, packet, parseReply, report } from './model';

const { document: doc, add } = collect('<source>.pdf', 'pdf');
for (let i = 1; i <= 8; i++) add({text: '第' + i + ' 段数据', line: i, page: i});
const segments = segmentsOf(doc);

describe('cited notes from long documents', () => {
  it('packs the next unprocessed range without transmitting other text or source coordinates', () => {
    const selected = nextBatch(segments, new Set([1,3]), 'summary');
    expect(selected.map(s => s.id)).toEqual([2,4,5,6,7,8]);
    const data = packet('summary', selected)!;
    expect(JSON.stringify(data)).not.toMatch(/source|第1 段|block|page/);
    const long = segments.map(s => ({...s, text: '甲'.repeat(590)}));
    expect(nextBatch(long, new Set(), 'outline')).toHaveLength(2);
  });

  it('rejects unsubmitted IDs, missing citations, duplicate IDs and extra fields', () => {
    const data = packet('outline', segments.slice(3,5))!;
    for (const refs of [[3],[],[4,4],['4'],[4,100]]) {
      expect(parseReply(JSON.stringify([{title:'A',text:'B',refs}]),data)).toBeNull();
    }
    expect(parseReply('[{"title":"A","text":"B","refs":[4],"url":"x"}]',data)).toBeNull();
    expect(parseReply('[]',data)?.points).toEqual([]);
    expect(parseReply('[{"title":"A","text":"B","refs":[5,4]}]',data)?.points[0].refs).toEqual([5,4]);
  });

  it('exports only reviewed points, escapes untrusted text and distinguishes processing from citation coverage', () => {
    const data = packet('summary',segments.slice(0,2))!;
    const group = parseReply('[{"title":"<img>","text":"Safe &","refs":[2]},{"title":"Unused","text":"X","refs":[1]}]',data)!;
    const later = parseReply('[]',packet('summary',segments.slice(5))!)!;
    const html = report(doc, segments, [later, group], new Set(['1:0']), 'summary', true);
    expect(html).toContain('已处理 5 / 8 段；已核对要点 1 条，引用 1');
    expect(html).toContain('href="#s-2"');
    expect(html).toContain('id="s-2"');
    expect(html).toContain('&lt;source&gt;');
    expect(html).toContain('&lt;img&gt;');
    expect(html).not.toMatch(/Unused|<img>|第1 段数据/);
  });

  it('orders interleaved batches by the earliest adopted reference, not by the first selected source', () => {
    const first = {
      ids: [1, 6, 7],
      points: [
        { title: 'Not approved', text: 'Omit this', refs: [1] },
        { title: 'Later', text: 'Two references', refs: [7, 6] }
      ]
    };
    const second = { ids: [2, 4], points: [{ title: 'Earlier', text: 'One reference', refs: [4] }] };
    const empty = { ids: [8], points: [] };
    const groups = [first, empty, second];
    const html = report(doc, segments, groups, new Set(['1:1', '2:0']), 'outline', true);
    expect(html.match(/<h2>[^<]+<\/h2>/g)).toEqual([
      '<h2>第 4 页 · 文字行 4</h2>', '<h2>第 6 页 · 文字行 6</h2>', '<h2>引用原文</h2>'
    ]);
    expect(html.indexOf('<h3>Earlier</h3>')).toBeLessThan(html.indexOf('<h3>Later</h3>'));
    expect(html).toContain('已处理 6 / 8 段；已核对要点 2 条，引用 3');
    expect(html).not.toMatch(/Not approved|Omit this|第[128] 段数据/);
    expect(html.match(/id="s-\d+"/g)).toEqual(['id="s-4"', 'id="s-6"', 'id="s-7"']);
    expect(first.points[1].refs).toEqual([7, 6]);
  });
});
