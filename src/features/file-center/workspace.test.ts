import { executeTask } from './execute'
import { expect,it } from 'vitest'
import { validatePlan } from './validatePlan'
import { recordExecutor } from './records'
import { checkBinding } from './fieldBinding'

const items={op:'items' as const,from:['s1'],columns:['名称'],link:'网址'}
const collect={op:'collect' as const,from:['f1','f2']}
const messages=['用户：从两份附件提取名称和网址，整理成清单']

it('本机交接只允许计划末端输出记录；必须消费每份材料、不能插入中间文件或任意地址',()=>{
  const parse=(steps:unknown[])=>validatePlan({steps},['csv','xlsx'],null,messages,undefined,true)
  const result=parse([collect,items])
  expect(result.steps).toEqual([collect,items])
  expect(checkBinding(result,0,'f2',['名称','网站'])).toMatchObject({ref:'f2',target:'网址'})
  expect(()=>validatePlan(result,['csv','xlsx'],null,messages)).toThrow()
  for(const steps of [[collect],[collect,{op:'export',as:'xlsx',from:['s1']}],
    [{...collect,from:['f1']},items],[collect,{...items,link:'私人备注'}],
    [collect,{...items,columns:['网址']}],[collect,items,{...items,from:['s2']}],
    [collect,{op:'unique',from:['s1']},{...items,from:['s2']}]]){
    expect(()=>parse(steps)).toThrow()
  }
})

it('从真实记录读取后不生成中间工作簿，保留重复项、首零和原材料位置',async()=>{
  const run=recordExecutor()
  const file=new File(['名称,网址,私有列\n001,https://example.org/,不输出\n001,https://example.org/,不输出'],'资料.csv')
  const step={...collect,from:['f1']}
  await run({step,id:'s1',inputs:[{ref:'f1',file}],keep:['s1']})
  const result=await run({step:items,id:'s2',inputs:[{ref:'s1'}],keep:[]})
  expect(result.file).toBeUndefined()
  expect(result.items?.map(x=>x.title)).toEqual(['001','001'])
  expect(result.items?.[1].origins[0]).toContain('第 3 行')
  expect(JSON.stringify(result.items)).not.toContain('不输出')
})

it('换批不得携带模型授权或漏掉新附件，空白输入不能沿用删行步骤',async()=>{
  const files=[new File(['编号,名称,网址'],'新.csv')]
  const previous={steps:[{op:'collect' as const,from:['f1']},{op:'unique' as const,from:['s1']},{...items,from:['s2']}]}
  const task={workspace:true,files,previous,messages:[],text:''}
  const signal=new AbortController().signal
  expect(await executeTask(task,signal)).toEqual({text:'你想怎么处理这些文件？'})
  for (const other of [{text:'只输出第一列'}, {approvedLayout:[]}, {decision:previous}, {files:files.concat(files)}]){
    await expect(executeTask({...task,...other},signal)).rejects.toThrow('invalid_file_action')
  }
})
