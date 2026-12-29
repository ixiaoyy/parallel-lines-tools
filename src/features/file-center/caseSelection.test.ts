import { expect, it } from 'vitest'
import { caseRequest, readSelection } from './caseSelection'
import { localPlan } from './intent'
import { validatePlan } from './execute'
import { caseRows } from '../../pages/tools/office/sheet-reconcile/caseRows'
import { reconcile, type Tables, type Rules } from '../../pages/tools/office/sheet-reconcile/reconcile'
import { readSourceTable } from '../../pages/tools/office/excel-merge/service'

const take='把有问题的记录单独整理出来，附上双方原始数据'
const formats=['xlsx','json']
it('只接受完整范围；否定、追问或附加操作不能降级成删行或擅自扩列',()=>{
  expect(caseRequest(take)).toEqual({scope:'issues',full:true})
  expect(caseRequest('改为只保留有差异的记录')).toEqual({scope:'changed',full:false})
  for(const request of ['不要只保留差异','只要差异吗？','只保留差异并去重','只保留差异和待复核','只保留金额大于50的记录'])
    expect(caseRequest(request)).toBeUndefined()
  expect(readSelection('只要差异',['用户：不要只要差异'])).toBeUndefined()
  expect(readSelection(take,['用户：只要差异'])).toBeUndefined()
})

it('第一次说明或拿到完整报告后再说，保留原件顺序、对照关系和后续容差',()=>{
  const base=localPlan('按编号核对金额',formats,null)!
  const next=localPlan(take,formats,'xlsx',base)!
  const plan=validatePlan(next,formats,'xlsx')
  expect(plan.steps[1]).toMatchObject({...base.steps[1],take:take.replace('，',',')})
  expect(plan.steps[2]).toEqual({op:'export',from:['s2'],as:'xlsx'})
  const changed=localPlan('误差改为0.01元',formats,'xlsx',plan)!
  expect(changed.steps[1]).toMatchObject({take:take.replace('，',','),rules:{tolerance:'0.01'}})
  expect(localPlan('按编号核对金额，只保留差异',formats,null)?.steps[1]).toMatchObject({op:'check',take:'只保留差异'})
  expect(()=>validatePlan({steps:plan.steps.slice(0,2)},formats,null)).toThrow()
  expect(()=>validatePlan(next,formats,null,['用户：按编号核对金额'])).toThrow()
})

it('跨页提取差异、单边、空键、重复行，不配对、不泄漏未选中的来源或额外列',async()=>{
  const shared=Array.from({length:24},(_,i)=>i+',OK,普通').join('\n')
  const load=(s:string)=>readSourceTable(new File(['编号,数量,备注\n'+shared+'\n'+s],'来源.csv'))
  const tables:Tables=[await load('a,0,A\nb,2,B\nb,2,C\n,0,D\nc,1,E'),await load('a,1,F\nb,2,G\nd,2,H')]
  const rules:Rules={keys:[[0,0]],values:[[1,1]],trimKeys:false,literal:false}
  const result=reconcile(tables,rules)
  const narrow=caseRows(tables,rules,result,[],{scope:'changed',full:false},false)
  expect(narrow.headers).not.toContain('备注')
  expect(narrow.entries.map(e=>e.cells.at(-1)?.value)).toEqual(['0','1'])
  expect(narrow.entries[0].origins[0]).toContain('第 26 行')
  const all=caseRows(tables,rules,result,[],{scope:'issues',full:true},false)
  expect(all.entries.map(e=>e.cells.at(-1)?.value)).toEqual(['A','F','B','C','G','D','E','H'])
  expect(caseRows(tables,rules,result,[],{scope:'unmatched',full:false},false).entries).toHaveLength(2)
  expect(caseRows(tables,rules,result,[],{scope:'review',full:false},false).entries).toHaveLength(4)
})
