import { expect, it } from 'vitest'
import { executeTask, validatePlan } from './execute'
import { documentRequest, wholeBody, type DocumentStep } from './documentIntent'

const previous:DocumentStep={op:'compareDocs',base:2,normalize:true,from:['f1','f2']}
const files=['a.txt','b.md'].map(name=>new File(['正文'],name))
const run=(text:string,input=files)=>executeTask({text,files:input,messages:[],previous:{steps:[previous]}},new AbortController().signal)

it('基准编号独立于已生成的报告，空白处理与基准分别沿用',()=>{
  expect(documentRequest('比较两份合同')).toEqual({base:1,normalize:false})
  expect(documentRequest('以第一份为基准',files,previous)).toEqual({base:1,normalize:true})
  expect(documentRequest('不忽略空白差异',files,previous)).toEqual({base:2,normalize:false})
  expect(documentRequest('只看第3页',[new File(['x'],'a.pdf')])).toBeUndefined()
  expect(documentRequest('比对这两份文件',[new File(['x'],'a.csv'),new File(['y'],'b.xlsx')])).toBeUndefined()
})

it('不把指定条款、外观和法律判断当作整份正文交付，越界不改用第一份',async()=>{
  for (const goal of ['只看第3条','比对两份合同的印章','比较文档并判断法律风险','合并 PDF 并比对差异','请对比两份文件第3到5页有什么不同'])
    expect(await run(goal)).toEqual({text:wholeBody})
  expect(await run('改用第三份作基准')).toEqual({text:'这里只有 2 份文档，请指定其中一份作为基准。'})
  expect(await run('比对文档',Array(7).fill(files[0]))).toEqual({text:'本次未添加。最多 6 个文件，合计 60 MB，请分批处理。'})
  expect(await run('比对文档',[files[0],new File(['x'],'b.doc')])).toEqual({text:'b.doc · 请选择 PDF、DOCX、UTF-8 的 TXT 或 Markdown。'})
  expect(()=>validatePlan({steps:[previous]},['txt','md'],null,['用户：比对文档'])).toThrow()
})
