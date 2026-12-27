import { describe, expect, it } from 'vitest';
import { collect } from '../../../../features/documents/source';
import { segmentsOf } from '../../../../features/documents/segments';
import { locate, mayMark, report, requirements, suggest, terms, type Review } from './match';

describe('resume role self-check', () => {
  it('preserves original requirements and line numbers; rejects batches rather than truncating', () => {
    const text = '熟悉 JavaScript\n\n需要项目管理\n熟悉 JavaScript';
    expect(requirements(text)).toEqual([{line:1,text:'熟悉 JavaScript'},{line:3,text:'需要项目管理'},{line:4,text:'熟悉 JavaScript'}]);
    expect(requirements('x\n'.repeat(41))).toBeNull();
    expect(requirements('x'.repeat(20001))).toBeNull();
    expect(requirements(' \r\n')).toBeNull();
  });

  it('does literal evidence search, without matching JavaScript as Java or PostgreSQL as SQL', () => {
    expect(suggest('能在 JavaScript 项目验证降级，使用 PostgreSQL 和 C++')).toEqual(['JavaScript','C++','PostgreSQL']);
    const search=locate([{text:'Built JavaScript UI and used PostgreSQL.'},{text:'Java batch jobs with SQL and Ｃ＋＋.'}],['Java','SQL','C++']);
    expect(search).toEqual([{index:1,hits:['Java','SQL','C++']}]);
    expect(locate([{text:'literal x[0] and +()'},{text:'x0 sample'}],['x[0]'])).toEqual([{index:0,hits:['x[0]']}]);
  });

  it('finds plus-separated skills without splitting C++ or C#', () => {
    expect(suggest('熟悉 Vue+TypeScript、Java＋Spring Boot、Python+SQL')).toEqual([
      'TypeScript', 'Python', 'Java', 'SQL', 'Vue', 'Spring Boot'
    ]);
    const blocks = [{text:'Vue+TypeScript'}, {text:'Ｃ＋＋ / C#'}, {text:'C#+.NET'}, {text:'JavaScript+MySQL'}];
    expect(locate(blocks, ['Vue','TypeScript','C','C++','C#','.NET','Java','SQL'])).toEqual([
      {index:0,hits:['Vue','TypeScript']}, {index:1,hits:['C++','C#']}, {index:2,hits:['C#','.NET']}
    ]);
  });

  it('counts each search term once even when pasted in different widths or cases', () => {
    const words = terms('Vue, VUE, Ｖｕｅ, Docker, Redis, Git, SQL, Java, React, Linux, Excel');
    expect(words).toEqual(['Vue','Docker','Redis','Git','SQL','Java','React','Linux']);
    expect(locate([{text:'Vue'}, {text:'Git 和 SQL'}], words)).toEqual([
      {index:1,hits:['Git','SQL']}, {index:0,hits:['Vue']}
    ]);
  });

  it('keeps undecided states distinct and does not allow positive decisions without citations', () => {
    expect(mayMark('supported',[])).toBe(false);
    expect(mayMark('partial',[])).toBe(false);
    expect(mayMark('missing',[])).toBe(true);
    expect(mayMark('supported',[0])).toBe(true);
  });

  it('exports only the reviewed source evidence with a real location, escaping all user text', () => {
    const {document,add}=collect('<private.pdf>','pdf');
    add({page:1,line:2,text:'Java <script>literal</script>'});
    add({page:3,line:1,text:'PRIVATE CONTACT'});
    document.emptyPages.push(2);
    const reviews=new Map<number,Review>([[1,{status:'supported',sources:[0]}],[3,{status:'unreviewed',sources:[1]}]]);
    const result=report(document,segmentsOf(document),requirements('Java <required>\n\nOther')!,reviews,true);
    expect(result).toContain('已核对 1 / 2');
    expect(result).toContain('第 1 页 · 文字行 2');
    expect(result).toContain('岗位行 3 · 待核对');
    expect(result).toContain('可能为空白页或扫描页：2');
    expect(result).toContain('&lt;script&gt;literal');
    expect(result).not.toMatch(/private\.pdf|PRIVATE CONTACT|<script>|第 3 页/);
  });
});
