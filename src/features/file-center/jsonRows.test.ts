import { expect, it } from 'vitest'
import { read, utils } from 'xlsx'
import { readLayout } from './jsonLayout'
import { describeJson, jsonRows, type JsonStep } from './jsonRows'
import { recordExecutor } from './records'
import { validatePlan } from './execute'
import { jsonPlan, jsonReply } from './jsonIntent'

const source=(value:unknown)=>new File([typeof value==='string'?value:JSON.stringify(value)],'未公开.json')
const auto:JsonStep = {op:'json',from:['f1'],each:'',columns:[]}

it('不预设顶层字段或业务名，扫描全部记录，原样保留相同行、长整数、空值、false 和 0',async()=>{
  const file=source('[{"id":12345678901234567890,"ok":false,"n":0},{"id":12345678901234567890,"ok":false,"n":0},{"new":null,"s":""}]')
  const run=recordExecutor()
  const result=await run({step:auto,id:'s1',inputs:[{ref:'f1',file}],keep:['s1']})
  expect(result.count).toBe(3)
  const out=await run({step:{op:'export',from:['s1'],as:'xlsx'},id:'s2',inputs:[{ref:'s1'}],keep:[]})
  const workbook=read(await out.file!.arrayBuffer())
  const rows=utils.sheet_to_json(workbook.Sheets['结果'],{header:1,defval:null})
  expect(rows[0]).toEqual(['id','ok','n','new','s'])
  expect(rows[1]).toEqual(['12345678901234567890',false,0,null,null])
  expect(rows[2]).toEqual(rows[1])
  expect(workbook.Sheets['来源'].B4.v).toContain('null：new')
  expect(workbook.Sheets['来源'].B3.v).toContain('$[1]')
})

it('同层多个列表不自动配对；用户决定粒度后按自身祖先带字段，末尾成员可新增字段',async()=>{
  const file=source({result:{list:[{own:'A',left:[{k:1},{k:2}],right:[1,2,3]},{own:'B',left:[]},{own:'C',left:[{k:3,x:'X'}]}]}})
  const initial=await jsonRows(file,'f1',auto)
  expect(initial).toMatchObject({ask:{kind:'each'}})
  const plan=jsonPlan('把 JSON 转成 Excel',['json'])!
  const next=jsonReply(plan,{plan,index:0,choices:{},page:0,json:{kind:'each'}},'每条left一行')
  const result=await jsonRows(file,'f1',next.steps[0] as JsonStep)
  if (!('data' in result)) throw Error('missing rows')
  expect(result.data.headers).toEqual(['own','k','x'])
  expect(result.data.entries.map(r=>r.cells.map(c=>c?.value))).toEqual([['A',1,undefined],['A',2,undefined],['C',3,'X']])
  expect(result.data.entries[2].origins[0]).toContain('$.result.list[2].left[0]')
})

it('不照猜同名属性，点号键与嵌套不同；不能让未提及的删除重复行混入转换',async()=>{
  const input=source({'master.id':'A',master:{id:0},other:{id:'Z'}})
  expect(await jsonRows(input,'f1',{...auto,columns:[['id','编号']]})).toMatchObject({ask:{kind:'field'}})
  const data=await jsonRows(input,'f1',{...auto,columns:[['$["master.id"]','原值'],['master.id','编号']]})
  expect(data).toMatchObject({data:{headers:['原值','编号'],entries:[{cells:[{value:'A'},{value:0}]}]}})
  expect(await jsonRows(source('{"broken":'), 'f1',auto)).toEqual({issue:'invalidJson'})
  const steps=[auto,{op:'unique',from:['s1']},{op:'export',from:['s2'],as:'xlsx'}]
  for (const message of ['把JSON转为Excel','保留重复行','去重了吗？','不要去重','检查重复行']) {
    expect(()=>validatePlan({steps},['json'],null,['用户：整行去重','用户：'+message])).toThrow()
  }
  expect(validatePlan({steps},['json'],null,['用户：整行去重'])).toEqual({steps})
})

it('授权预览只含结构，覆盖后出现的键，不含数组下标、动态身份键、文件名或值',async()=>{
  const item=source({packs:[{asset:'secret-117',active:false},{asset:'secret-119',later:[{amount:139.14}]}],
    private:{'123456789':{location:'not here'},'person@example.test':'never','line\nvalue':'skip'}})
  const described=await describeJson(item)
  const paths=['$.packs[]','$.packs[].active','$.packs[].asset','$.packs[].later[]','$.packs[].later[].amount']
  expect(described).toEqual({paths})
  const layout=[{source:'f1',paths}]
  expect(readLayout(layout,['json'])).toEqual(layout)
  for (const bad of [[{...layout[0],value:'bad'}],[{source:'f2',paths}],layout.concat(layout),
    [{source:'f1',paths:['$.packs[0].asset']}],[{source:'f1',paths:['$.x','$.x']}]]) {
    expect(readLayout(bad,['json','csv'])).toBeUndefined()
  }
  const columns=[['$.packs[].asset','设备'],['$.packs[].later[].amount','数量']]
  const plan={steps:[{op:'json',from:['f1'],each:'$.packs[].later[]',columns},{op:'export',from:['s1'],as:'xlsx'}]}
  const messages=['用户：每次一行，导出设备和数量']
  expect(validatePlan(plan,['json'],null,messages,layout)).toEqual(plan)
  expect(()=>validatePlan(plan,['json'],null,messages)).toThrow()
  expect(()=>validatePlan(plan,['json'],null,messages,[{source:'f2',paths}])).toThrow()
  expect(()=>validatePlan(plan,['json'],null,['用户：导出设备'],layout)).toThrow()
})
