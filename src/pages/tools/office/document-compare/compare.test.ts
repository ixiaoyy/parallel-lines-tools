import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readDocument } from '../../../../features/documents/source';
import { segmentsOf } from '../../../../features/documents/segments';
import { compare } from './compare';
import { htmlReport, passageParts, warnings } from './report';

/** 合成含修订和表格的最小正文片段，独立于真实用户资料。 */
async function fixture(content: string) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('word/document.xml', '<w:document xmlns:w="urn:test"><w:body>' + content + '</w:body></w:document>');
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'base.docx');
}
const read = (file: File) => readDocument(file, () => {});
const text = (body: string, name = 'sample.txt') => read(new File([body], name));

describe('document text comparison', () => {
  it('preserves Word run order, tables, blank paragraph positions and current revision text', async () => {
    const input = await fixture(
      '<w:p/><w:p><w:r><w:t>A &amp; B </w:t></w:r><w:del><w:r><w:delText>30</w:delText></w:r></w:del>' +
      '<w:ins><w:r><w:t>15</w:t></w:r></w:ins></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>001</w:t>' +
      '<w:tab/><w:t>金额</w:t><w:drawing/></w:r></w:p></w:tc></w:tr></w:tbl>'
    );
    const doc = await read(input);
    expect(doc.blocks).toEqual([{ line: 2, text: 'A & B 15' }, { line: 3, text: '001\t金额' }]);
    expect(warnings(doc, true)).toHaveLength(2);
  });

  it('distinguishes paragraph tab stops from text and keeps nonbreaking hyphens and XML references', async () => {
    const doc = await read(await fixture(
      '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>' +
      '<w:r><w:t>PX</w:t><w:noBreakHyphen/><w:t>007</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>&#x7532;&#20057; &#x20000; &amp;#x7532;</w:t><w:ptab/><w:t>0</w:t></w:r></w:p>'
    ));
    const reference = await text('PX\u2011007\n甲乙 𠀀 &#x7532;\t0');
    expect(doc.blocks).toEqual(reference.blocks);
    expect(compare(doc, reference, false)?.changes).toEqual([]);
    const altered = await text('PX007\n甲乙 𠀀 &#x7532;\t0');
    expect(compare(doc, altered, true)?.changes).toMatchObject([{ type:'edit', before:0, after:0 }]);
  });

  it('omits directly hidden runs from downstream text and the report, without renumbering paragraphs', async () => {
    const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>PRIVATE-ONLY</w:t></w:r>';
    const doc = await read(await fixture(
      '<w:p>' + hidden + '</w:p><w:p><w:r><w:t>PX</w:t></w:r>' + hidden +
      '<w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>07</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:vanish w:val="true"/></w:rPr><w:t>PRIVATE-TRUE</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:vanish w:val="off"/></w:rPr><w:t>OFF</w:t></w:r>' +
      '<w:r><w:rPr><w:vanish w:val="false"/></w:rPr><w:t>0</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:rPrChange><w:rPr><w:vanish/></w:rPr></w:rPrChange></w:rPr>' +
      '<w:t>visible</w:t></w:r></w:p>'
    ));
    expect(doc.blocks).toEqual([{line:2,text:'PX07'}, {line:4,text:'OFF0'}, {line:5,text:'visible'}]);
    expect(segmentsOf(doc).map(s => s.text)).toEqual(['PX07', 'OFF0', 'visible']);
    const other = await text('PX08\nOFF0\nvisible');
    const html = htmlReport({ docs:[doc,other], results:[compare(doc,other,false)!], normalize:false }, true);
    expect(html).not.toContain('PRIVATE');
    expect(html).toContain('正文段落 2');
    expect(html).toContain('标记为隐藏');
    await expect(read(await fixture('<w:p>' + hidden + '</w:p>'))).rejects.toMatchObject({ issue:'noText' });
  });

  it('locates adjacent paragraph changes by original lines and ignores whitespace only on request', async () => {
    const a = await text('标题\r\n\r\n第  1 条\n30 天\n完');
    const b = await text('标题\n第 1 条\n15 天\n完\n附加约定');
    const diff = compare(a, b, true)!;
    expect(diff.equal).toBe(3);
    expect(diff.changes).toMatchObject([{ type: 'edit', before: 2, after: 2 }, { type: 'add', after: 4 }]);
    expect(diff.changes[0].parts?.filter(p => p.removed).map(p => p.value)).toEqual(['30']);
    expect(compare(a, b, false)?.changes).toHaveLength(3);
    expect(compare(b, a, true)?.changes[1].type).toBe('delete');
    const html = htmlReport({ docs: [a,b], results: [diff], normalize: true }, true);
    expect(html).toContain('第 4 行');
    expect(html).toContain('第 3 行');
    expect(html).toContain('<del>30</del>');
    expect(html).toContain('<ins>15</ins>');
  });

  it('keeps the exact text on both sides but does not highlight ignored whitespace around an edit', async () => {
    const lines = ['  Payment\t  in 30 days ', 'Payment in 15  days\t'];
    const docs = await Promise.all(lines.map(value => text(value)));
    const result = compare(docs[0], docs[1], true)!;
    for (const [i, original] of lines.entries()) {
      const parts = passageParts(result.changes[0], original, i === 0, true);
      expect(parts.map(p => p.text).join('')).toBe(original);
      expect(parts.filter(p => p.changed).map(p => p.text)).toEqual([i === 0 ? '30' : '15']);
    }
    const html = htmlReport({ docs, results: [result], normalize: true }, true);
    expect(html).toContain('  Payment\t  in <del>30</del> days ');
    expect(html).toContain('Payment in <ins>15</ins>  days\t');
    const strict = compare(docs[0], docs[1], false)!;
    expect(strict.changes[0].parts!.some(p => p.removed && !p.value.trim())).toBe(true);
    const split = compare(await text('AB'), await text('A  B'), true)!;
    expect(passageParts(split.changes[0], 'A  B', false, true).filter(p => p.changed))
      .toEqual([{text:'  ',changed:true}]);
  });

  it('does not invent pairs for different-sized replacement blocks', async () => {
    const diff = compare(await text('A\nold\nB'), await text('A\nnew1\nnew2\nB'), false)!;
    expect(diff.changes.map(x => x.type)).toEqual(['delete','add','add']);
    expect(diff.changes.every(x => x.uncertain)).toBe(true);
  });

  it('exports every version with only escaped literal source and filenames', async () => {
    const a = await text('x\nKeep', '<img>.txt');
    const b = await text('Keep\n<script>bad()</script>', 'B.txt');
    const c = await text('x\nKeep', 'C.txt');
    const html = htmlReport({ docs: [a,b,c], results: [compare(a,b,false)!,compare(a,c,false)!], normalize: false }, false);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;img&gt;');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('C.txt');
    expect(html).toContain('No changes in the extracted text.');
  });

  it('rejects unreadable or unsupported data, not a false no-change report', async () => {
    await expect(text(' \n\n')).rejects.toMatchObject({ issue:'noText' });
    await expect(text('old','bad.doc')).rejects.toMatchObject({ issue:'type' });
    await expect(read(await fixture('<w:p><w:t>broken'))).rejects.toMatchObject({ issue:'invalid' });
    await expect(read(await fixture('<!DOCTYPE test><w:p/>'))).rejects.toMatchObject({ issue:'invalid' });
    await expect(text('a\n'.repeat(20001))).rejects.toMatchObject({ issue:'large' });
  });
});
