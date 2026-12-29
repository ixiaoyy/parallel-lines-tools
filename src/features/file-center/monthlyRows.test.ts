import { describe, expect, it } from 'vitest'
import { read, utils, write } from 'xlsx'
import type { MonthlyStep } from './monthlyIntent'
import { monthlyPlan, monthlyReply } from './monthlyIntent'
import { recordExecutor } from './records'
import { validatePlan } from './execute'
import { recipeBatch } from './recipeBatch'
import { readSourceTable } from '../../pages/tools/office/excel-merge/service'

const monthly: MonthlyStep = { op:'monthly',from:['s2'],date:'日期',amount:'金额',group:'门店' }
const input = () => {
  const sheet = utils.aoa_to_sheet([
    ['日期','门店','金额','单号'],['2025-12','北',100,'A'],['2026-01','北',-2,'B'],
    ['2026-01','北',0,'B'],['2026-01','北',0,'B'],['2026-01','北',5,'C']
  ])
  sheet.C4 = { t:'n', f:'2+3' }
  sheet.C5 = { t:'e', v:7 }
  sheet.C6 = { t:'n', v:5, f:'2+3' }
  const book = utils.book_new()
  utils.book_append_sheet(book,sheet,'订单')
  return new File([write(book,{type:'array',bookType:'xlsx'})],'清单.xlsx')
}

describe('月报计划与来源',()=>{
  it('只接收明确的月报请求，改口径时沿用已有筛选，不把其他分析降级为求和',()=>{
    for (const text of ['按月汇总金额并发送邮件','排除退款后按月汇总金额','按月汇总金额，按降幅排名','生成月报，再预测下月']) {
      expect(monthlyPlan(text,['csv'])).toBeUndefined()
    }
    const previous=validatePlan({steps:[
      {op:'collect',from:['f1']},{op:'filter',from:['s1'],field:'门店',test:'equals',value:'北'},monthly
    ]},['xlsx'],null)
    const next=monthlyPlan('金额改成实付',['xlsx'],previous)!
    expect(next.steps.slice(0,2)).toEqual(previous.steps.slice(0,2))
    expect(next.steps.at(-1)).toMatchObject({amount:'实付',group:'门店'})
    expect(monthlyReply('按比例计算',monthly,monthly)).toBeUndefined()
    expect(monthlyReply('不分组',monthly,monthly)?.group).toBe('')
    expect(()=>validatePlan(previous,['xlsx'],null,['用户：生成月报'])).toThrow('invalid_file_action')
  })

  it('表格错误不触发同键折叠，缺缓存和错误行排除，有缓存按已存金额计入；核对仍严格拒绝缓存',async()=>{
    const file=input()
    const strict=await readSourceTable(file)
    expect(strict.origins[4].diagnostics).toBeDefined()
    expect(strict.rows[4][2]).toBeNull()
    const run=recordExecutor()
    await run({id:'s1',step:{op:'collect',from:['f1']},inputs:[{ref:'f1',file}],keep:['s1'],mergeCells:true})
    const clean=await run({id:'s2',step:{op:'tidy',from:['s1'],trim:false,key:'单号'},inputs:[{ref:'s1'}],keep:['s2']})
    expect(clean.conflict).toBeUndefined()
    expect(clean.count).toBe(5)
    const preview=await run({id:'s3',step:{op:'export',from:['s2'],as:'xlsx'},inputs:[{ref:'s2'}],keep:['s2']})
    const merge=read(await preview.file!.arrayBuffer())
    expect(merge.Sheets['结果'].C4).toBeUndefined()
    expect(merge.Sheets['结果'].C6.v).toBe(5)
    expect(merge.Sheets['结果'].C6.f).toBeUndefined()
    expect(JSON.stringify(utils.sheet_to_json(merge.Sheets['来源']))).toContain('无缓存公式')
    const output=await run({id:'s4',step:monthly,inputs:[{ref:'s2'}],keep:[]})
    if (output.monthly?.kind!=='report') throw new Error('expected report')
    const {data}=output.monthly
    expect(data.input).toBe(5)
    expect(data.months.map(row=>row.cents)).toEqual([10000,300])
    expect(data.skipped.map(row=>[row.line,row.reason])).toEqual([[4,'formula'],[5,'cellError']])
    expect(data.included.map(row=>row.line)).toEqual([2,3,6])
  })
})

it('已存规则的预览和导出接同一份月报，未确认冲突时不能汇总，已移出行保留原值', async () => {
  const run=recipeBatch()
  const fields=['日期','门店','金额','单号']
  const batch={
    files:[new File(['日期,门店,金额,单号\n2026-01,A,10,001\n2026-02,A,30,001\n2026-02,A,2,002'],'订单.csv')],
    recipe:{ type:'pingx-excel-merge-v1' as const, slots:[{from:fields,to:fields}], key:'单号', trim:true, conflict:'first' as const },
    labels:{source:'来源',sheet:'结果',file:'导出.xlsx',audit:'复核',reason:'原因',decision:'取舍',line:'行',pending:'待定',
      excluded:'移除',kept:'保留',same:'相同',conflict:'冲突',missing:'缺键',formula:'公式',cellError:'错误'}
  }
  expect(await run({batch,text:''})).toMatchObject({kind:'preview',conflicts:1,policy:'ask'})
  expect(await run({month:monthly,text:'生成月报'})).toMatchObject({kind:'preview',policy:'ask'})
  await run({text:'最后一条'})
  const report=await run({month:monthly,text:'生成月报'})
  if (report.kind!=='month'||report.output.kind!=='report')throw Error('missing report')
  expect(report.output.data.months.map(r=>r.cents)).toEqual([3200])
  expect(report.output.data.skipped[0]).toMatchObject({file:'订单.csv',line:2,reason:'removed',amount:{value:'10'}})
  expect(await run({text:'确认导出'})).toMatchObject({kind:'done',count:2})
  const next=await run({month:{...monthly,group:''},text:'不分组'})
  if(next.kind!=='month'||next.output.kind!=='report')throw Error('lost report')
  expect(next.output.data.included.map(r=>r.line)).toEqual([3,4])
})
