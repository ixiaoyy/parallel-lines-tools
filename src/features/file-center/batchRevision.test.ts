import { expect,it } from 'vitest'
import { reviseColumns } from './recordRevision'
import { localPlan, type Plan } from './intent'
import { changesBatch, hasRevision, priorMessage } from './batchRevision'
import { newSession, nextListTask } from './fileSession'
import type { Repeat } from './workspaceRepeat'

const files=[new File(['[]'],'新文件.json')]
const text='这批也按刚才的来，不过只留第一项改为只留前两项。'
const repeat:Repeat={
  formats:['json'],messages:['用户：按状态保留开放的项目并对照书签','助手：不要携带的问题'],
  read:{steps:[{op:'json',from:['f1'],each:'$.保密[]',columns:[]},{op:'items',from:['s1'],columns:[],link:''}]},
  sheet:false,actions:{title:'旧标题',format:'list',steps:[['result',[],'']],sections:[['筛选',1]],todo:null,end:true},
  changes:[{request:'用户：按名称倒序，只留第一项',plan:{title:'第一项',format:'pdf',steps:[['previous',1,1]],sections:[['项',1]],todo:null,end:true}}],
}
const state={...newSession(),joint:{delivery:{text:'上批结果',groups:[]},repeat}}

it('明确沿用和修改时只带已有要求和最终交付格式，不能把结果、授权和旧路径送去规划',()=>{
  const next=nextListTask(state,files,text,false)
  if (!next || typeof next==='string') throw new Error()
  expect(next.action).toBeUndefined()
  expect(next.task.workspace).toBe(true)
  expect(hasRevision(next.task.messages)).toBe(true)
  const [prior,latest]=next.task.messages
  expect(prior).toMatch(/开放的项目并对照书签[\s\S]+名称倒序[\s\S]+PDF/)
  expect(prior).not.toMatch(/保密|新文件|上批结果|旧标题|不要携带/)
  expect(latest).toBe('用户：'+text)
  expect(priorMessage([prior,latest],'word').match(/上批交付/g)).toHaveLength(1)
  expect(nextListTask(state,[new File(['x'],'记录.csv')],text,false)).toBe('你想怎么处理这些文件？')
})

it('纯重做走旧路径，否定、独立新任务或提问不读取前批描述',()=>{
  for(const goal of ['','同样处理','这批也一样','换一批照旧']) expect(nextListTask(state,files,goal,false)).toHaveProperty('action.repeat')
  for(const goal of ['不要按上次的来，只留两项','只列出两项','这批也按刚才的来吗？','这批也按刚才的来，不过忽略上次要求'])
    expect(nextListTask(state,files,goal,false)).toBeUndefined()
  for(const goal of ['按上次的要求，只改为升序','跟上次一样，但是导出 Word','只留第三项，其余不变','同样处理，另外排除草稿','这次按刚才的来，但不要按上次的排序']) expect(changesBatch(goal)).toBe(true)
})

it('底表有删行时不直接套用；联动工作簿使用本批重建的结果，不暴露 JSON',()=>{
  const sheet={...repeat,sheet:true,read:{steps:[{op:'export' as const,from:['f1'],as:'xlsx' as const}]}}
  const changed={...state,joint:{...state.joint,repeat:sheet}}
  const next=nextListTask(changed,files,text,false)
  if (!next || typeof next==='string') throw new Error()
  expect(next.context).toMatchObject({formats:[],last:'xlsx'})
  expect(next.context?.layout).toBeUndefined()
  expect(next.task.last).toBeUndefined()
  expect(next.task.previous).toBe(sheet.read)
  expect(nextListTask({...state,joint:{...state.joint,repeat:{...sheet,read:{steps:[{op:'unique',from:['s1']}]}}}},files,text,false)).toBe('你想怎么处理这些文件？')
})

it('只去掉明确重开的独立开场白，操作本身的否定和新旧文件边界不能丢',()=>{
  const plan=localPlan('把 JSON 转成 Excel。',['json'],null)
  expect(plan?.steps.at(-1)).toMatchObject({op:'export',as:'xlsx'})
  expect(localPlan('不要按上次的做，把 JSON 转成 Excel。',['json'],null)).toEqual(plan)
  expect(localPlan('不要按上次的做，不要把 JSON 转成 Excel。',['json'],null)).toBeUndefined()
  expect(localPlan('不要按上次的规则去重，把 JSON 转成 Excel。',['json'],null)).not.toEqual(plan)
})

it('先说下一批只等待附件；补充条件只消费一次，未收到文件时不问本批额度',()=>{
  const state={...newSession(),joint:{...jointCopy()}}
  const start='下一批还按刚才的来，不过改成只留前两项。'
  expect(nextListTask(state,[],start,false)).toBe('把要处理的文件发来吧。')
  expect(nextListTask(state,[],'另外只要标题',false)).toBe('把要处理的文件发来吧。')
  const action=nextListTask(state,files,'',false)
  if (!action || typeof action==='string') throw new Error()
  expect(action.task.workspace).toBe(true)
  expect(action.task.text).toBe(start+'，另外只要标题')
  expect(action.task.messages[0]).toContain('开放的项目')
  expect(nextListTask(state,files,'',false)).toHaveProperty('action.repeat')
})

it('等待时取消、重新指定独立任务或附件不符，均不得串入原先的修改',()=>{
  const state={...newSession(),joint:jointCopy()}
  const wait=()=>nextListTask(state,[],'下一批只留第二项',false)
  expect(wait()).toBe('把要处理的文件发来吧。')
  expect(nextListTask(state,[],'算了',false)).toBe('已取消。')
  expect(nextListTask(state,files,'把 JSON 转成 Excel',false)).toBeUndefined()
  wait()
  expect(nextListTask(state,files,'不要按上次的做，把 JSON 转成 Excel',false)).toBeUndefined()
  wait()
  expect(nextListTask(state,[new File(['x'],'材料.docx')],'',false)).toBe('你想怎么处理这些文件？')
  expect(nextListTask(state,[],'下一批不要按上次的做，把 JSON 转成 Excel',false)).toBe('把要处理的文件发来吧。')
  const action=nextListTask(state,files,'',false)
  if (!action || typeof action==='string') throw new Error()
  expect(action.task.messages).toEqual(['用户：不要按上次的做，把 JSON 转成 Excel'])
  expect(action.task.workspace).toBeUndefined()
})

function jointCopy() {
  return {delivery:{text:'已交付',groups:[]},repeat}
}

it('普通导出先等材料，保留按批修改的原话，不携带旧成品、助手提示或未确认的字段结构',()=>{
  const previous=localPlan('把 JSON 转成 Excel，只保留编号、金额',['json'],null)!
  const source={...newSession(),previous,last:new File(['表'],'旧.xlsx'),files:[new File(['旧'],'上一批.json')],
    messages:['用户：把 JSON 转成 Excel，只保留编号、金额','助手：请确认私有路径']}
  const request='下一批还按刚才的来，不过再加一列渠道。'
  expect(nextListTask(source,[],request,false)).toBe('把要处理的文件发来吧。')
  const next=nextListTask(source,files,'',false)
  if (!next || typeof next==='string') throw new Error()
  expect(next.task.files).toEqual(files)
  expect(next.task.last).toBeUndefined()
  expect(next.task.text).toBe(request)
  expect(next.task.messages.join('')).not.toMatch(/私有路径|旧.xlsx|上一批.json/)
  expect(hasRevision(next.task.messages)).toBe(true)
  expect(nextListTask(source,[],request,false)).toBe('把要处理的文件发来吧。')
  expect(nextListTask(source,[],'取消',false)).toBe('已取消。')
  expect(nextListTask(source,files,'',false)).not.toHaveProperty('task.text',request)
  expect(nextListTask(source,[new File(['x'],'新.pdf')],request,false)).toBe('你想怎么处理这些文件？')
})

it('换批时新增、去掉或调整列顺序保留过滤依据和映射，复合条件不能被识别成一个列名',()=>{
  const previous:Plan={steps:[
    {op:'json',from:['f1'],each:'$.visits[]',columns:[['$.visits[].ref','编号'],['金额','金额'],['是否有效','有效']]},
    {op:'filter',from:['s1'],field:'有效',test:'equals',value:'是'},
    {op:'pick',from:['s2'],fields:['编号','金额']},
    {op:'export',from:['s3'],as:'xlsx'},
  ]}
  const next=reviseColumns(previous,'下一批还按刚才的来，不过再加一列渠道。')!
  expect(next.steps[2]).toMatchObject({fields:['编号','金额','渠道']})
  expect(next.steps[0]).toMatchObject({columns:[['$.visits[].ref','编号'],['金额','金额'],['是否有效','有效'],['渠道','渠道']]})
  expect(previous.steps[2]).toMatchObject({fields:['编号','金额']})
  const removed=reviseColumns(next,'换一批照旧，去掉金额')!
  expect(removed.steps[0]).toMatchObject({columns:[['$.visits[].ref','编号'],['是否有效','有效'],['渠道','渠道']]})
  expect(removed.steps[1]).toEqual(previous.steps[1])
  expect(reviseColumns(removed,'按上次的要求，只保留渠道、编号')?.steps[2]).toMatchObject({fields:['渠道','编号']})
  for(const phrase of ['下一批再加一列渠道，然后去重','再加一列金额大于100','下一批只留前两项','不要再加一列渠道','去掉未知','去掉金额、编号']) expect(reviseColumns(previous,phrase)).toBeUndefined()
  const unique:Plan={steps:[previous.steps[0],{op:'unique',from:['s1']},...previous.steps.slice(2)]}
  expect(reviseColumns(unique,'再加一列渠道')).toBeUndefined()
})
