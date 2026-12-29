import { expect, it } from 'vitest'
import { listContext, listInput, reviseList } from './listQuery'

const make=(name:string)=>({text:'清单',groups:[{name,rows:[{title:'同名',url:'',origins:[name+'.csv'],reference:'第 2 行'}]}]})
const joint={delivery:make('新'),earlier:make('旧')}
it('只在确实比较时使用上批，确认上下文不带条目、位置和文件名',()=>{
  const context=listContext('只保留第二项',joint)!
  expect(context).toEqual({messages:['用户：只保留第二项'],formats:[],last:null})
  expect(listInput(joint,context).payload.earlier).toBeNull()
  const multiple={delivery:{text:'分类',groups:[...make('旧').groups,...make('新').groups]}}
  expect(listContext('只看新',multiple)?.messages).toEqual(['用户：只看新（「新」是当前第 2 节）'])
  for(const request of ['从原表里再找','只保留第1页','把清单与书签核对','把 JSON 转成 Excel','把刚才那份转成 PDF'])
    expect(listContext(request,joint)).toBeUndefined()
})
it('回传下标绑定确切批次和原行，不接受伪造材料或越界编号',async()=>{
  const context=listContext('两批清单有什么变化',joint)!
  const query=listInput(joint,context)
  expect(query.payload.current).toEqual([[['同名','']]])
  expect(JSON.stringify(query.payload)).not.toContain('.csv')
  const reply=(index:unknown)=>query.result({format:'list',title:'变化',groups:[{name:'减少',rows:[index]}]})
  const answer=await reviseList(joint,context,reply(1),new AbortController().signal)
  expect(answer.delivery.groups[0].rows[0]).toMatchObject({origins:['上批 · 旧.csv'],reference:'上批 · 第 2 行'})
  expect(joint.earlier.groups[0].rows[0].origins).toEqual(['旧.csv'])
  for (const invalid of [2,-1,0.5,['伪造','https://example.org']]) expect(()=>reply(invalid)).toThrow()
})
