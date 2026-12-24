import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readDocument } from '../../../../features/documents/source';
import { compare } from './compare';
import { htmlReport, warnings } from './report';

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
