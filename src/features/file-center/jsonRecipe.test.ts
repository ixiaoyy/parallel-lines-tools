import { expect,it } from 'vitest'
import { jsonRows, type JsonStep } from './jsonRows'
import { projectJsonRecipe } from './recipeProjection'
import { readFileRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'
import type { Plan, Step } from './intent'

const start:JsonStep={op:'json',from:['f1'],each:'list',columns:[]}
const plan:Plan={steps:[start,{op:'rename',from:['s1'],columns:[['id','编号']]},
  {op:'pick',from:['s2'],fields:['店铺','编号']},{op:'export',from:['s3'],as:'xlsx'}]}
const source={each:'$.list[]',columns:[['$.店铺','店铺'],['$.list[].id','id'],['$.list[].备注','备注']] as [string,string][]}
const expected={type:'pingx-json-export-v1',as:'xlsx',each:'$.list[]',columns:[['$.店铺','店铺'],['$.list[].id','编号']]}

it('只保存已选的真实路径、列序和导出类型，既无值和行号也没有额外列',async()=>{
  const file=new File([JSON.stringify({店铺:'隐私值',list:[{id:'0001',备注:'不选择'},{id:'0001'}]})],'敏感文件.json')
  const out=await jsonRows(file,'f1',start)
  if (!('source' in out)) throw new Error('missing JSON projection')
  expect(out.source).toEqual(source)
  expect(projectJsonRecipe(plan,out.source)).toEqual(expected)
  expect(readFileRecipe(expected)).toEqual(expected)
  expect(projectJsonRecipe({steps:[start,{op:'export',from:['s1'],as:'txt'}]},out.source)?.as).toBe('txt')
})

it('不把筛选、去重、分支或旧版本依赖伪装为可重复的投影',()=>{
  const ops:Step[]=[{op:'filter',from:['s1'],field:'id',test:'equals',value:'私密值'},
    {op:'unique',from:['s1']},{op:'tidy',from:['s1'],trim:true,key:''},{op:'collect',from:['s1','f2']}]
  for (const op of ops) expect(projectJsonRecipe({steps:[start,op,{op:'export',from:['s2'],as:'xlsx'}]},source)).toBeUndefined()
  expect(projectJsonRecipe({steps:[{...start,from:['last']},...plan.steps.slice(1)]},source)).toBeUndefined()
})

it('跨窗口拒绝额外属性、行下标、同名覆盖、越过祖先读取其他数组和任意格式',()=>{
  for(const change of [{data:'禁止'},{as:'html'},{each:'$.list[1]'},{columns:[['$.email@host','邮箱']]},
    {columns:[['$.list[0].id','编号']]},{columns:[['$.others[].id','编号']]},{columns:[['$.list[].id','编号'],['$.店铺','编号']]},
    {columns:[['$.list[].id','编号','值']]},{columns:[['$.list[].id','账号123456789']]}])
    expect(readFileRecipe({...expected,...change})).toBeNull()
})
