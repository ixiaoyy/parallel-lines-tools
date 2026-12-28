import { describe, expect, it } from 'vitest'
import { read, utils } from 'xlsx'
import { validatePlan } from './execute'
import { localPlan } from './intent'
import { recordExecutor } from './records'

const collect = { op: 'collect', from: ['f1'] } as const
const filter = { op: 'filter', from: ['s1'], field: '状态', test: 'equals', value: '复核' }
const save = { op: 'export', from: ['s2'], as: 'xlsx' }

describe('自主组合文件操作', () => {
  it('实际类型决定可接续的步骤；正文可交给 PDF，表格可交给核对', () => {
    const steps = [collect,filter,save,{op:'check',from:['s3','f2'],rules:{
      keys:[['编号','编号']],values:[['数量','数量']],trimKeys:false,literal:false
    }}]
    expect(validatePlan({steps},['csv','xlsx'],null,['用户：状态为复核'])).toEqual({steps})
    const text = [collect,{op:'export',from:['s1'],as:'txt'},{op:'pdf',from:['s2','f2']}]
    expect(validatePlan({steps:text},['docx','png'],null).steps).toEqual(text)
    expect(localPlan('转成PDF',['csv'],null)).toBeUndefined()
  })

  it('拒绝未完成的记录集、虚构条件、错误引用及额外参数', () => {
    const parse = (steps: unknown[]) => validatePlan({steps},['csv'],null,['用户：仅状态为复核','助手：关闭'])
    for (const steps of [[collect],[collect,filter],[collect,filter,{op:'pdf',from:['s2']}],
      [collect,{...filter,value:'关闭'},save],[collect,{...filter,field:'类别'},save],
      [collect,{...filter,test:'regex'},save],[collect,{...filter,script:'ignored'},save],
      [collect,filter,{...save,as:'csv'}],[collect,filter,{...save,from:['s1']}], [collect,{...filter,from:['f1']},save]]) {
      expect(() => parse(steps)).toThrow('invalid_file_action')
    }
  })

  it('按列名对齐并精确去重，字符串不执行公式，来源行逐条保留', async () => {
    const run = recordExecutor()
    const first = new File(['编号,状态\n001,复核\n002,归档\n=3+2,复核'],'a.csv')
    const second = new File(['状态,编号\n复核,001'],'a.csv')
    const source = ['f1','f2']
    await run({id:'s1',step:{op:'collect',from:source},inputs:[{ref:'f1',file:first},{ref:'f2',file:second}],keep:['s1']})
    await run({id:'s2',step:{op:'filter',from:['s1'],test:'excludes',field:'',value:'归档'},inputs:[{ref:'s1'}],keep:['s2']})
    await run({id:'s3',step:{op:'unique',from:['s2']},inputs:[{ref:'s2'}],keep:['s3','s2']})
    const output = await run({id:'s4',step:{op:'export',from:['s3'],as:'xlsx'},inputs:[{ref:'s3'}],keep:['s2']})
    expect(output.count).toBe(2)
    const book = read(await output.file!.arrayBuffer())
    expect(book.Sheets['结果'].A2.v).toBe('001')
    expect(book.Sheets['结果'].A3.v).toBe('=3+2')
    expect(book.Sheets['结果'].A3.f).toBeUndefined()
    const audit = utils.sheet_to_json(book.Sheets['来源'],{header:1})
    expect(audit.slice(1)).toEqual([[2,'第 1 份 · a.csv · 第 2 行'],[2,'第 2 份 · a.csv · 第 2 行'],[3,'第 1 份 · a.csv · 第 4 行']])
    const other = await run({id:'s5',step:{op:'export',from:['s2'],as:'txt'},inputs:[{ref:'s2'}],keep:[]})
    expect(other.count).toBe(3)
  })
})
