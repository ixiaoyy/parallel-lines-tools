import { expect, it } from 'vitest'
import { importDeskTask, readDeskTask } from './deskTask'
import { fileVersions } from './fileVersions'
import type { Plan } from './intent'

const file=new File(['素材'],'行程.txt',{type:'text/plain'})
const pdf=new File(['PDF'],'行程.pdf',{type:'application/pdf'})
const files=[file]
const first={version:2,last:pdf,summary:'两页',plan:{steps:[{op:'pdf',from:['f1']}]},
  messages:['用户：转成 PDF'],photos:undefined,pages:2,recipe:undefined}
const third={...first,version:4,summary:'一页',messages:[...first.messages,'用户：只保留第2页'],
  plan:{steps:[{op:'extract',from:['last'],pages:'2'}]},pages:1}

it('同批非连续编号保留前序，回到旧版继续生成不覆盖后续版本',()=>{
  const task=readDeskTask({files,chain:[first,third]})
  const versions=fileVersions<Plan,unknown>()
  try {
    const turns=importDeskTask(task,item=>versions.record({...item,files},item.pages,false,item.photos,item.version))
    expect(turns.map(t=>t.text)).toEqual(['转成 PDF','两页','只保留第2页','一页'])
    expect(turns.map(t=>t.attachment?.version)).toEqual([undefined,2,undefined,4])
    expect(versions.restore('回到第3版')?.item).toBeUndefined()
    expect(versions.restore('回到上一版')?.item?.attachment.version).toBe(2)
    expect(versions.record({files,last:pdf,messages:[]}).version).toBe(5)
    expect(versions.restore('回到第4版')?.item?.plan).toEqual(third.plan)
  } finally { versions.clear() }
})

it('拒收外部链接、授权状态、换序、异常映射及格式不符的成品，整批检查后再展示',()=>{
  for(const altered of [{pending:{}},{authorization:true},{last:'https://example.invalid/'},{last:file},
    {version:2},{version:-1},{photos:[]},{plan:{steps:[{op:'pdf',from:['f3']}]}},{messages:[true]}]){
    expect(()=>readDeskTask({files,chain:[first,{...third,...altered}]})).toThrow()
  }
  expect(()=>readDeskTask({files,chain:[first],pending:{}})).toThrow()
})

it('工作台自产 Word 只能作为唯一原件和首版，文档就是后续操作的来源',()=>{
  const doc=new File(['fixture'],'清单.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})
  const source={...first,last:doc,plan:undefined,summary:'清单',messages:[],pages:undefined}
  const output={...first,version:3,messages:['用户：把刚才那份转成 PDF']}
  const task=readDeskTask({files:[doc],chain:[source,output]})
  expect(task.chain[0].last).toBe(doc)
  expect(task.chain[1].plan).toEqual(first.plan)
  for(const bad of [{...source,messages:['用户：原始请求']},{...source,last:file},{...source,pages:1},{...source,recipe:{}}])
    expect(()=>readDeskTask({files:[doc],chain:[bad]})).toThrow()
  expect(()=>readDeskTask({files:[doc,file],chain:[source]})).toThrow()
  expect(()=>readDeskTask({files:[doc],chain:[source,{...source,version:3}]})).toThrow()
})

it('工作台直接交付的 PDF 可以单独接续，不能夹带用过的原始附件或历史授权',()=>{
  const item={...first,last:pdf,summary:'清单',messages:[],plan:undefined,pages:undefined}
  expect(readDeskTask({files:[pdf],chain:[item]}).chain[0].last).toBe(pdf)
  expect(()=>readDeskTask({files:[file,pdf],chain:[item]})).toThrow()
  expect(()=>readDeskTask({files:[pdf],chain:[{...item,approval:true}]})).toThrow()
})

it('文档报告只接收原始编号、同批全部文件和固定下载类型',()=>{
  const docs=[file,new File(['修订'],'修改.md')]
  const last=new File(['报告'],'文档比对报告.html',{type:'application/octet-stream'})
  const step={op:'compareDocs',base:2,normalize:false,from:['f1','f2']}
  const task=(steps:unknown[],report=last)=>({files:docs,chain:[{...first,pages:undefined,last:report,plan:{steps}}]})
  expect(readDeskTask(task([step])).chain[0].plan?.steps).toEqual([step])
  for (const steps of [[step,step],[{...step,base:0}],[{...step,from:['f2','f1']}],[{...step,from:['f2']}],[{...step,normalize:1}]])
    expect(()=>readDeskTask(task(steps))).toThrow()
  expect(()=>readDeskTask(task([step],new File(['x'],last.name,{type:'text/html'})))).toThrow()
})
