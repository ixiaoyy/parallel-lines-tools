import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { collect } from '../../../../features/documents/source';
import { convertMarkdown } from '../../converters/markdown-to-docx/service';
import { exportText, packet, parseReply, segmentsOf, type Draft } from './model';

function fixture(...text: string[]) {
  const { document, add } = collect('not-shared.docx', 'docx');
  text.forEach((value, i) => add({ text: value, line: i + 2 }));
  return document;
}

describe('reviewed document translation', () => {
  it('keeps source order, code points and limits the explicit payload', () => {
    const a = '😀'.repeat(749) + '。';
    const segments = segmentsOf(fixture(a, 'Do not send.'));
    expect(segments.filter(s => s.block === 0).map(s => s.text).join('')).toBe(a);
    const first = packet('en', segments.slice(0, 1))!;
    expect(Object.keys(first)).toEqual(['type','language','items']);
    expect(JSON.stringify(first)).not.toMatch(/Do not send|not-shared|block/);
    expect(packet('en', Array.from({length:6}, (_,i)=>({...segments[0], id:i+1})))).toBeNull();
  });

  it('rejects partial, duplicate or extra model outputs and keeps IDs unambiguous', () => {
    for (const raw of ['[{"id":2,"text":"ok"}]', '[{"id":2,"text":"a"},{"id":2,"text":"b"}]',
      '[{"id":2,"text":"a"},{"id":4,"text":"b"}]', '[{"id":2,"text":"a"},{"id":3,"text":""}]',
      '[{"id":2,"text":"a"},{"id":3,"text":"b","file":"bad"}]']) expect(parseReply(raw,[2,3])).toBeNull();
    const result = parseReply('[{"id":3,"text":"B"},{"id":2,"text":"A"}]',[2,3])!;
    expect(result.get(3)).toEqual({text:'B', reviewed:false});
  });

  it('produces a distinct DOCX with cites, reviewed text, partial coverage and no active image links', async () => {
    const doc = fixture('期限：30 天。', '未译机密段落');
    const segments = segmentsOf(doc);
    const drafts = new Map<number,Draft>([[1,{text:'Due in 30 days. ![tag](https://example.invalid/a.jpg) <b>$2</b>',reviewed:true}],
      [2,{text:'DRAFT ONLY',reviewed:false}]]);
    const markdown = exportText(doc, segments, drafts, 'en', true, true);
    const file = await JSZip.loadAsync(await convertMarkdown(markdown));
    const xml = await file.file('word/document.xml')!.async('string');
    const rels = await file.file('word/_rels/document.xml.rels')!.async('string');
    for (const item of ['30 天','Due in 30 days','正文段落 2','1 / 2','未核对','&lt;b&gt;']) expect(xml.replace(/<[^>]+>/g, '')).toContain(item);
    expect(xml).not.toMatch(/DRAFT ONLY|未译机密段落|w:drawing/);
    expect(rels).not.toMatch(/TargetMode="External"/);
    expect(exportText(doc, segments, drafts, 'en', false, true)).not.toContain('期限');
  });
});
