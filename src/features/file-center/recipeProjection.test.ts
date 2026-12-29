import { describe, expect, it } from 'vitest'
import { read, utils } from 'xlsx'
import type { Plan } from './intent'
import { projectRecipe } from './recipeProjection'
import { recipeBatch } from './recipeBatch'

const columns = new Map([['f1', ['单号','数量']],['f2',['编号','数量']]])
const formats = ['csv','xlsx']
const plan: Plan = {steps:[
  {op:'collect',from:['f1']},
  {op:'collect',from:['f2']},
  {op:'rename',from:['s2'],columns:[['编号','单号']]},
  {op:'collect',from:['s1','s3']},
  {op:'tidy',from:['s4'],key:'单号',trim:true},
  {op:'export',from:['s5'],as:'xlsx'}
]}
const recipe = projectRecipe(plan,formats,columns)!
const labels = {
  file:'merged.xlsx',sheet:'合并',source:'来源',audit:'复核',reason:'原因',decision:'处理',line:'原行',
  kept:'保留',excluded:'排除',same:'相同',conflict:'冲突',pending:'待定',missing:'缺失',formula:'公式',cellError:'错误'
}
const csv = (text: string) => new File([text],'文件.csv')

describe('原规则与文件中心互通', () => {
  it('只保留实际字段及可重现的规则，拒绝缺件、来源重复、跳步和部分保存', () => {
    expect(recipe).toEqual({
      type:'pingx-excel-merge-v1',
      slots:[{from:['单号','数量'],to:['单号','数量']},{from:['编号','数量'],to:['单号','数量']}],
      key:'单号',trim:true,conflict:'ask'
    })
    for (const step of [
      {op:'filter',from:['s4'],field:'数量',test:'equals',value:'1'},
      {op:'unique',from:['s4']},{op:'collect',from:['s3','s1']},{op:'collect',from:['s1','s1']},
    ] as Plan['steps']) {
      const altered=structuredClone(plan)
      altered.steps[4]=step
      expect(projectRecipe(altered,formats,columns)).toBeUndefined()
    }
    expect(projectRecipe(plan,formats,new Map())).toBeUndefined()
    expect(projectRecipe(plan,['csv','txt'],columns)).toBeUndefined()
    expect(projectRecipe(plan,[...formats,'csv'],columns)).toBeUndefined()
  })
  it('换件重新确认：上批末行不继承。没有预览或回复附带其他条件时不生成文件',async()=>{
    const run=recipeBatch()
    const batch={labels,recipe:{...recipe,conflict:'last' as const},files:[
      csv('单号,数量\n A,1\nB,2'),csv('编号,数量\nA ,3')
    ]}
    expect(await run({batch,text:'导出'})).toMatchObject({kind:'preview',conflicts:1,policy:'ask'})
    expect(await run({text:'确认导出'})).toMatchObject({kind:'preview',conflicts:1,policy:'ask'})
    expect(await run({text:'保留第一条'})).toMatchObject({kind:'preview',count:2,removed:1})
    expect(await run({text:'确认导出并发邮件'})).toMatchObject({kind:'preview'})
    const result=await run({text:'确认导出'})
    if(result.kind!=='done')throw new Error('expected download')
    const book=read(await result.file.arrayBuffer())
    const rows=utils.sheet_to_json(book.Sheets['合并'],{header:1})
    expect(rows).toEqual([['单号','数量','来源'],['A','1','1 · 文件.csv'],['B','2','1 · 文件.csv']])
    expect(utils.sheet_to_json(book.Sheets['复核'])).toHaveLength(2)
  })
  it('不能只凭列数相等套用新文件，确认改名后原规则不变',async()=>{
    const run=recipeBatch()
    const batch={labels,recipe,files:[csv('单号,金额\n001,1'),csv('编号,数量\n002,2')]}
    expect(await run({batch,text:''})).toMatchObject({kind:'changed',changes:[{missing:['数量'],extra:['金额']}]})
    expect(await run({text:'按列名对齐'})).toMatchObject({kind:'changed'})
    expect(await run({text:'导出'})).toMatchObject({kind:'changed'})
    expect(await run({text:'第1份的金额对应数量'})).toMatchObject({kind:'preview',count:2})
    expect(recipe.slots[0].from).toEqual(['单号','数量'])
  })
})
