import { afterEach, describe, expect, it, vi } from 'vitest'
import { read, utils } from 'xlsx'
import { executeTask, validatePlan, type FileTask } from './execute'
import { recordExecutor, type Command } from './records'
import { tablePlan } from './mergeIntent'
import { decisionFor } from './mergeDecision'

// 仅替换线程边界，实际读取 CSV、合并、取舍和写回 Excel 都用正式实现。
function harness() {
  vi.stubGlobal('Worker', class {
    run = recordExecutor()
    onmessage?: (event: {data: unknown}) => void
    terminate() {}
    async postMessage(command: Command) { this.onmessage?.({ data:await this.run(command) }) }
  })
  return (input: Partial<FileTask> & { text:string }) => executeTask({
    messages:['用户：' + input.text], files:batch(), ...input
  }, new AbortController().signal)
}
const csv = (data: string) => new File([data],'清单.csv',{type:'text/csv'})
const batch = () => [
  csv('编号,名称,金额\n001,A,10\n1,B,20\n,无编号,0\n007,不变,40'),
  csv('金额,编号,名称\n11,001,A\n40,007,不变\n5,010,=1+1')
]
const goal = '合并这两份表，按编号去重'
afterEach(() => { vi.unstubAllGlobals() })

describe('按键合并与连续取舍', () => {
  it('完整要求才本地执行；不把按键合并、按时间最新或多列规则擅自改成按键去重', () => {
    for (const query of ['合并两个 Excel，按编号去重','去掉首尾空格，再按编号去重','按编号去重']) {
      expect(tablePlan(query,['csv','xlsx'])?.steps[1]).toMatchObject({op:'tidy',key:'编号'})
    }
    for (const query of ['按编号合并表格','合并表格，按编号和名称去重','合并表格，然后发送','不要去重','合并成两张表']) {
      expect(tablePlan(query,['csv','xlsx'])).toBeUndefined()
    }
    for (const reply of ['好的','保留时间最新的','不要保留第一条','保留最后一条并发邮件']) {
      expect(decisionFor(reply)).toBeUndefined()
    }
  })

  it('未确认不交付，首行、末行、全留结果独立；同值只留一份，空键不丢，换批不继承决定', async () => {
    const run = harness()
    const waiting = await run({text:goal})
    expect(waiting.file).toBeUndefined()
    expect(waiting.details?.join()).toContain('第 2 份')
    const pending = waiting.pending!
    expect((await run({text:'继续',pending})).file).toBeUndefined()
    expect((await run({text:'取消',pending})).pending).toBeUndefined()
    for (const [text,amount,n] of [['第一条','10',5],['保留最后一条','11',5],['全部保留','10',6]] as const) {
      const result = await run({text,pending})
      const book = read(await result.file!.arrayBuffer())
      const rows = utils.sheet_to_json<string[]>(book.Sheets['结果'],{header:1}).slice(1)
      expect(rows.length).toBe(n)
      expect(rows.find(row=>row[0]==='001')?.[2]).toBe(amount)
      expect(rows.find(row=>row[0]==='1')?.[2]).toBe('20')
      expect(rows.some(row=>row[1]==='无编号')).toBe(true)
      expect(rows.filter(row=>row[0]==='007')).toHaveLength(1)
      const evidence = JSON.stringify(utils.sheet_to_json(book.Sheets['来源']))
      expect(evidence).toContain('同键冲突')
      expect(evidence).toContain('相同记录')
      expect(evidence).toContain('缺少键值')
      const next = await run({text:'这批也一样',previous:result.plan})
      expect(next.pending?.index).toBe(1)
      expect(next.file).toBeUndefined()
    }
  })

  it('先分别对齐异名列，再处理冲突，接着过滤；答案不能省略原计划的后续目标', async () => {
    const run = harness()
    const files = [csv('编号,名称\nA,旧\nB,旧\nB,旧'),csv('代码,名称\nA,新')]
    const decision = {steps:[
      {op:'collect',from:['f1']},{op:'collect',from:['f2']},
      {op:'rename',from:['s2'],columns:[['代码','编号']]},
      {op:'collect',from:['s1','s3']},{op:'tidy',from:['s4'],key:'编号',trim:false},
      {op:'filter',from:['s5'],field:'名称',test:'equals',value:'新'},
      {op:'export',from:['s6'],as:'xlsx'}
    ]}
    const text = '把代码对齐到编号，按编号去重，只留名称为新的记录'
    const {pending,file} = await run({text,files,decision})
    expect(pending?.index).toBe(4)
    expect(file).toBeUndefined()
    const done = await run({text:'保留最后一条',pending,files})
    const book = read(await done.file!.arrayBuffer())
    expect(utils.sheet_to_json(book.Sheets['结果'])).toEqual([{编号:'A',名称:'新'}])
    const audit = utils.sheet_to_json(book.Sheets['来源'],{header:1})
    expect(JSON.stringify(audit)).not.toContain('相同记录')
    expect(JSON.stringify(audit)).toContain('同键冲突')
    const steps = structuredClone(decision.steps)
    Object.assign(steps[4],{policy:'first'})
    expect(()=>validatePlan({steps},['csv','csv'],null,[text])).toThrow('invalid_file_action')
  })

  it('缺列先核实，翻页不替用户决定', async () => {
    const run = harness()
    const files = [csv('单号,金额\n'+Array.from({length:12},(_,i)=>'A,'+i).join('\n'))]
    const missing = await run({text:'按编号去重',files})
    expect(missing.pending?.missingKey).toBe(true)
    const start = await run({text:'单号',files,pending:missing.pending})
    expect(start.details).toHaveLength(10)
    const page = await run({text:'下一页',files,pending:start.pending})
    expect(page.details).toHaveLength(2)
    expect(page.file).toBeUndefined()
    expect((await run({text:'保留最后一条',files,pending:page.pending})).file).toBeInstanceOf(File)
  })
})

it('分支分别追问，第二处决定不覆盖第一处；换批时没有回答可继承', async () => {
  const run = harness()
  const files = [csv('编号,数量\nA,1\nA,2'),csv('编号,数量\nB,3\nB,4')]
  const decision = { steps:[
    {op:'collect',from:['f1']},{op:'tidy',from:['s1'],key:'编号',trim:false},
    {op:'collect',from:['f2']},{op:'tidy',from:['s3'],key:'编号',trim:false},
    {op:'collect',from:['s2','s4']},{op:'export',from:['s5'],as:'xlsx'}
  ] }
  const first = await run({text:'两表分别按编号去重，之后合并',files,decision})
  expect(first.pending?.index).toBe(1)
  const second = await run({text:'保留第一条',pending:first.pending,files})
  expect(second.pending?.index).toBe(3)
  expect(second.file).toBeUndefined()
  const complete = await run({text:'最后一条',pending:second.pending,files})
  const workbook = read(await complete.file!.arrayBuffer())
  expect(utils.sheet_to_json(workbook.Sheets['结果'],{header:1})).toEqual([['编号','数量'],['A','1'],['B','4']])
  const blank = await run({text:'',files,previous:complete.plan})
  expect(blank.file).toBeUndefined()
  expect(blank.pending).toBeUndefined()
  expect(blank.text).toBe('你想怎么处理这些文件？')
  const next = await run({text:'同样处理',files,previous:complete.plan})
  expect(next.pending).toMatchObject({index:1,choices:{}})
})

it('逐份对齐允许多份原件复用同一列名，改列与追问不丢筛选，不沿用冲突决定', async () => {
  const run = harness()
  const files = [csv('编号,状态,金额\n001,正常,1\n003,撤回,40'),csv('编码,状态,金额\n001,正常,2'),csv('编码,状态,金额\n002,正常,3')]
  const text = '把第二份的编码对应编号，第三份的编码对应编号，按编号去重，状态排除撤回'
  const decision = {steps:[
    {op:'collect',from:['f1','f2','f3'],align:[['f2','编码','编号'],['f3','编码','编号']]},
    {op:'tidy',from:['s1'],trim:false,key:'编号'},
    {op:'filter',from:['s2'],field:'状态',test:'excludes',value:'撤回'},
    {op:'export',from:['s3'],as:'xlsx'}
  ]}
  const pending = (await run({text,decision,files})).pending
  const complete = await run({files,pending,text:'保留最后一条'})
  const first = read(await complete.file!.arrayBuffer())
  expect(utils.sheet_to_json(first.Sheets['已移出'],{header:1})[1]).toEqual([2,'第 1 份 · 清单.csv',2,'同键冲突','001','正常','1'])
  expect(complete.recipe).toBeUndefined()
  const again = await run({files,previous:complete.plan,last:complete.file,text:'第三份的编码改为外部编号'})
  expect(again.file).toBeUndefined()
  expect(again.pending?.choices).toEqual({})
  const second = await run({files,pending:again.pending,text:'保留第一条'})
  const result = read(await second.file!.arrayBuffer())
  expect(utils.sheet_to_json(result.Sheets['结果'],{header:1,defval:null})).toEqual([
    ['编号','状态','金额','外部编号'],['001','正常','1',null],[null,'正常','3','002']
  ])
  expect(JSON.stringify(utils.sheet_to_json(result.Sheets['来源']))).not.toContain('撤回')
})

it('不覆盖同源列，补正后保持原件顺序，保存规则按真实列名和每份映射投影',async()=>{
  const run=harness()
  const files=[csv('编号,金额\nA,1'),csv('编码,金额\nB,2')]
  const first=await run({files,text:'合并两份表，第2份的编码对应金额'})
  expect(first.pending?.alignment).toEqual(['f2','编码'])
  expect(first.file).toBeUndefined()
  const second=await run({files,text:'第二份的编码对应编号',pending:first.pending})
  if (second.recipe?.type!=='pingx-excel-merge-v1') throw new Error('expected sheet recipe')
  expect(second.recipe.slots[1]).toEqual({from:['编码','金额'],to:['编号','金额']})
  const follow=await run({files,previous:second.plan,last:second.file,text:'按编号去重'})
  if (follow.recipe?.type!=='pingx-excel-merge-v1') throw new Error('expected sheet recipe')
  expect(follow.recipe.slots[1].to).toEqual(['编号','金额'])
  expect(follow.recipe.key).toBe('编号')
  expect(tablePlan('第2份的编码对应编号，合并表格，然后发邮件',['csv','csv'])).toBeUndefined()
})

it('保留重复不是放弃整个任务，遇到冲突可以直接撤销去重，再按原字段和顺序交付',async()=>{
  const run=harness()
  const files=[csv('编号,金额\nA,1\nA,1'),csv('编号,金额\nA,2')]
  const normal=await run({text:'合并这两份表，不要去重',files})
  const ask=await run({text:'合并这两份表，按编号去重',files})
  expect(ask.pending).toBeDefined()
  const revised=await run({text:'不去重',files,pending:ask.pending})
  for(const item of [normal,revised]) {
    const book=read(await item.file!.arrayBuffer())
    expect(utils.sheet_to_json(book.Sheets['结果'],{header:1})).toEqual([['编号','金额'],['A','1'],['A','1'],['A','2']])
    expect(book.Sheets['已移出']).toBeUndefined()
  }
})

it('按实际字段筛选跨文件记录，不能把拼写不同的那份静默当作零条命中',async()=>{
  const run=harness()
  const files=[new File(['{"rows":[{"station_id":"A","qty":11},{"station_id":"B","qty":19}]}'],'采样.json'),
    csv('stationId,qty\nA,17\nB,23')]
  const text='合并两份数据，只保留 stationId 为 A 的行'
  const decision={steps:[{op:'json',from:['f1'],each:'',columns:[]},{op:'collect',from:['s1','f2']},
    {op:'filter',from:['s2'],field:'stationId',test:'equals',value:'A'},{op:'export',from:['s3'],as:'xlsx'}]}
  const check=await run({text,files,decision})
  expect(check.file).toBeUndefined()
  expect(check.pending?.binding).toMatchObject({ref:'f1',target:'stationId',suggestion:'station_id'})
  const done=await run({text:'确认',files,pending:check.pending})
  const book=read(await done.file!.arrayBuffer())
  expect(utils.sheet_to_json(book.Sheets['结果'],{header:1})).toEqual([['stationId','qty'],['A',11],['A','17']])
  expect(book.Sheets['来源'].B2.v).toContain('$.rows[0]')
  expect(book.Sheets['来源'].B3.v).toContain('第 2 份')
  const decline=await run({text:'留空',files,pending:check.pending})
  expect(utils.sheet_to_json(read(await decline.file!.arrayBuffer()).Sheets['结果'])).toHaveLength(1)
  const again=await run({text:'同样处理',files,previous:decline.plan})
  expect(again.pending?.binding?.ref).toBe('f1')
})

it('混合来源按分支和已改过的名字追问，只依据真实列名修正；取消不产出文件',async()=>{
  const run=harness()
  const files=[new File(['[{"code":"01","score":90},{"code":"01","score":90}]'],'原始.json'),csv('标识,score\n01,70')]
  const text='把 code 改为编号，选编号为 01 的，只导出 score'
  const decision={steps:[{op:'json',from:['f1'],each:'',columns:[]},{op:'rename',from:['s1'],columns:[['code','编号']]},
    {op:'collect',from:['s2','f2']},{op:'filter',from:['s3'],field:'编号',test:'equals',value:'01'},
    {op:'pick',from:['s4'],fields:['score']},{op:'export',from:['s5'],as:'xlsx'}]}
  const check=await run({text,files,decision})
  expect(check.pending?.binding?.ref).toBe('f2')
  expect((await run({text:'取消',files,pending:check.pending})).file).toBeUndefined()
  const wrong=await run({text:'无法确定',files,pending:check.pending})
  expect(wrong.pending).toBeDefined()
  const done=await run({text:'用标识',files,pending:wrong.pending})
  const book=read(await done.file!.arrayBuffer())
  expect(utils.sheet_to_json(book.Sheets['结果'],{header:1})).toEqual([['score'],[90],[90],['70']])
})

it('再导出和改列不丢业务名称、任一过滤条件、原始位置或相同行',async()=>{
  const run=harness()
  const files=[new File([JSON.stringify({rows:[
    {tag:'N',value:11,flag:'Y'},{tag:'N',value:11,flag:'Y'},
    {tag:'N',value:40,flag:'X'},{tag:'S',value:45,flag:'Y'}
  ]})],'记录.json')]
  const paths=['$.rows[]','$.rows[].tag','$.rows[].value','$.rows[].flag']
  const answer={steps:[
    {op:'json',from:['f1'],each:paths[0],columns:[[paths[1],'区域'],[paths[2],'数量'],[paths[3],'状态']]},
    {op:'filter',from:['s1'],field:'状态',test:'equals',value:'Y'},
    {op:'pick',from:['s2'],fields:['区域','数量']},
    {op:'export',from:['s3'],as:'xlsx'}
  ]}
  const done=await run({files,decision:answer,approvedLayout:[{source:'f1',paths}],text:'只要状态为 Y 的记录，导出区域和数量'})
  const repeated=await run({files,previous:done.plan,last:done.file,text:'导出 Excel'})
  expect(repeated.file).toBe(done.file)
  expect(repeated.reissued).toBe(true)
  const changed=await run({files,previous:done.plan,last:done.file,text:'只保留数量和区域'})
  expect(changed.review).toBeUndefined()
  const book=read(await changed.file!.arrayBuffer())
  expect(utils.sheet_to_json(book.Sheets['结果'],{header:1})).toEqual([['数量','区域'],[11,'N'],[11,'N'],[45,'S']])
  const text='在当前结果里只看区域是 N 的记录'
  const context={files,text,last:changed.file,previous:changed.plan}
  expect((await run(context)).review?.layout).toBeUndefined()
  const next={steps:[{op:'collect',from:['last']},{op:'filter',from:['s1'],field:'区域',test:'equals',value:'N'},
    {op:'export',from:['s2'],as:'xlsx'}]}
  const result=await run({...context,decision:next})
  const filtered=read(await result.file!.arrayBuffer())
  expect(utils.sheet_to_json(filtered.Sheets['结果'],{header:1})).toEqual([['数量','区域'],[11,'N'],[11,'N']])
  expect(filtered.Sheets['来源'].B3.v).toContain('$.rows[1]')
  const wider={steps:[{op:'json',from:['f1'],each:'',columns:[]},{op:'export',from:['s1'],as:'xlsx'}]}
  await expect(run({...context,decision:wider})).rejects.toThrow('invalid_file_action')
})

it('换批仅有外层变化时一次核实映射，按新来源重算；不能跨批引用旧文件',async()=>{
  const run=harness()
  const previous=validatePlan({steps:[
    {op:'json',from:['f1'],each:'$.teams[].members[]',columns:[['$.teams[].code','部门'],['$.teams[].members[].name','成员'],['$.teams[].members[].old','已取消的列']]},
    {op:'filter',from:['s1'],field:'部门',test:'equals',value:'西'},
    {op:'pick',from:['s2'],fields:['成员']},
    {op:'export',from:['s3'],as:'xlsx'}
  ]},['json'],null)
  const teams=[{code:'西',members:[{name:'A'},{name:'A'}]},{code:'东',members:[{name:'C'}]}]
  const files=[new File([JSON.stringify({data:{teams}})],'新批.json')]
  const waiting=await run({files,previous,text:'同样处理'})
  expect(waiting.file).toBeUndefined()
  expect(waiting.details).toEqual(['导出列：成员'])
  expect(waiting.pending?.json?.move).toEqual({oldBase:'$',newBase:'$.data'})
  const next=await run({files,text:'确认',pending:waiting.pending})
  const book=read(await next.file!.arrayBuffer())
  expect(utils.sheet_to_json(book.Sheets['结果'],{header:1})).toEqual([['成员'],['A'],['A']])
  expect(book.Sheets['来源'].B2.v).toContain('$.data.teams[0].members[0]')
  const ambiguous=await run({files:[new File([JSON.stringify({x:{teams},y:{teams}})],'两组.json')],previous,text:'同样处理'})
  expect(ambiguous.file).toBeUndefined()
  expect(ambiguous.pending?.json?.move).toBeUndefined()
})
