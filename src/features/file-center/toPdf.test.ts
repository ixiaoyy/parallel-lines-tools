import { readWord } from '../documents/word';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertSources, wrapBody } from './pdfPages';
import { pdfInputs, publishPdf, toPdf } from './toPdf';

const source = (name: string, value = '示例正文') => new File([value], name);

/** 只记录主线程向 Worker 的交接和释放；实际绘制、解码与 PDF 回读由浏览器验收。 */
function intercept() {
  const sent = vi.fn();
  const terminated = vi.fn();
  vi.stubGlobal('Worker', class {
    postMessage = sent;
    terminate = terminated;
  });
  return { sent, terminated };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('file center PDF', () => {
  it('preserves line breaks, tabs and Unicode at wrapping boundaries', () => {
    const lines = [...wrapBody('甲乙旅🧭丙\r\n\n末尾\t字', 4, line => Array.from(line).length)];
    expect(lines).toEqual(['甲乙旅🧭', '丙', '', '末尾  ', '  字']);
  });

  it('refuses an empty batch, unsupported or empty files, and a 21st file before spawning', async () => {
    const { sent } = intercept();
    for (const files of [[], [source('item.gif')], [source('empty.docx', '')], Array(21).fill(source('a.png'))]) {
      await expect(toPdf(files, new AbortController().signal)).rejects.toThrow();
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it('passes mixed input in order and terminates on cancellation', async () => {
    const { sent, terminated } = intercept();
    const signal = new AbortController();
    const files = pdfInputs.map(ext => source('same.' + ext.toUpperCase()));
    const job = toPdf(files, signal.signal);
    expect(sent).toHaveBeenCalledWith(files.map((file, i) => ({
      file, imageType: ['image/png', 'image/jpeg', 'image/jpeg', 'image/webp', '', ''][i]
    })));
    signal.abort();
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminated).toHaveBeenCalledOnce();
    await expect(toPdf(files, signal.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(sent).toHaveBeenCalledOnce();
  });

  it('terminates an unresponsive conversion instead of delivering a late result', async () => {
    vi.useFakeTimers();
    const { terminated } = intercept();
    const job = toPdf([source('a.txt')], new AbortController().signal);
    vi.advanceTimersByTime(120_000);
    await expect(job).rejects.toThrow('pdf_failed');
    expect(terminated).toHaveBeenCalledOnce();
  });

  it('never synthesizes a default page or skips a corrupt source', async () => {
    await expect(convertSources([])).rejects.toThrow('pdf_empty');
    await expect(convertSources([{ file: source('blank.txt', '  \n'), imageType: '' }])).rejects.toThrow('noText');
    await expect(convertSources([{ file: source('bad.docx'), imageType: '' }])).rejects.toThrow();
    await expect(convertSources([
      { file: source('bad.png'), imageType: 'image/png' }, { file: source('ok.txt'), imageType: '' }
    ])).rejects.toThrow('invalidImage');
  });
});

it('只读 Word 明确的标题样式，不吞掉正常正文或带隐藏标记的修订', async()=>{
  const zip=new JSZip()
  zip.file('[Content_Types].xml','<Types/>')
  zip.file('word/document.xml','<w:document xmlns:w="urn:word"><w:body>'+
    ['Heading1','Heading2','Normal'].map(style=>'<w:p><w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>'+
      '<w:r><w:rPr><w:vanish/></w:rPr><w:t>隐藏</w:t></w:r><w:r><w:t>可见</w:t></w:r></w:p>').join('')+
    '</w:body></w:document>')
  const doc=await readWord(new File([await zip.generateAsync({type:'arraybuffer'})],'分节.docx'))
  expect(doc.blocks).toEqual([{line:1,text:'可见',heading:1},{line:2,text:'可见',heading:2},{line:3,text:'可见'}])
})

it('直接出 PDF 只向排版线程交付可见段落，拒绝隐藏原件或额外指令',async()=>{
  const {sent,terminated}=intercept()
  const title={style:'heading',text:'汇总'}
  const line={style:'body',text:'第 1 行'}
  const signal=new AbortController()
  for (const data of [[],[line],[title,{...line,script:'bad'}],[title,{...line,text:'x'.repeat(500001)}]]) {
    expect(()=>publishPdf(data,signal.signal)).toThrow()
  }
  expect(sent).not.toHaveBeenCalled()
  const task=publishPdf([title,line],signal.signal)
  expect(sent).toHaveBeenCalledWith({blocks:[{heading:1,line:1,text:'汇总'},{line:2,heading:undefined,text:'第 1 行'}]})
  signal.abort()
  await expect(task).rejects.toMatchObject({name:'AbortError'})
  expect(terminated).toHaveBeenCalledOnce()
})
