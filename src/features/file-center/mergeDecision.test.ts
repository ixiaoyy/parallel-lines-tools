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
      const next = await run({text:'',previous:result.plan})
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
  const next = await run({text:'',files,previous:complete.plan})
  expect(next.pending).toMatchObject({index:1,choices:{}})
})
