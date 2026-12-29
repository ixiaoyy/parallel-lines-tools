import { expect, it, vi } from 'vitest'
import { readDelivery, workspaceReview } from './workspaceReview'
import { executeTask } from './execute'
import { readSnapshot } from './readSnapshot'

vi.mock('./execute',()=>({executeTask:vi.fn()}))
vi.mock('./readSnapshot',()=>({readSnapshot:vi.fn()}))

const items=[{title:'名称',url:'https://example.org/',origins:['第 1 份 · 私密文件名.csv · 第 8 行']}]
const delivered={type:'delivery',title:'核对',groups:[{name:'项目',rows:[0]}]}
const task={text:'按名称整理清单',messages:['用户：按名称整理清单'],files:[new File(['内容'],'私密文件名.csv')]}
const context={messages:task.messages,formats:['csv'],last:null}

it('一次本机取数；非结果列、文件名和来源不跨窗，最终按编号回到原件',async()=>{
  const review=workspaceReview(task,context,new AbortController().signal)
  const post=vi.fn()
  vi.mocked(executeTask).mockResolvedValueOnce({text:'',items})
  await review.handle({type:'read',decision:{steps:[]}},post)
  expect(post).toHaveBeenCalledWith({type:'rows',rows:[['名称','https://example.org/','第 1 份 · 第 8 行']]})
  await expect(review.handle({type:'read',decision:{}},post)).rejects.toThrow()
  await review.handle({type:'save'},post)
  expect(review.saving).toBe(true)
  await expect(review.handle({type:'save'},post)).rejects.toThrow()
  const result=await review.handle(delivered,post)
  expect(result?.groups[0].rows[0].origins).toEqual(items[0].origins)
  expect(review.saving).toBe(false)
  await expect(review.handle(delivered,post)).rejects.toThrow()
})

it('跨窗索引必须指向实际选中的记录，拒绝脚本、带凭据的链接和未知下载类型',()=>{
  for(const ref of [-1,1,0.5,['标题','javascript:alert(1)'],['标题','https://person@example.org/']])
    expect(()=>readDelivery({...delivered,groups:[{name:'结果',rows:[ref]}]},items)).toThrow()
  expect(()=>readDelivery({...delivered,file:new File(['bad'],'fake.pdf',{type:'text/html'})},items)).toThrow()
})

it('直接从上一份 Excel 读取时不能索取本轮未提到的字段，取消后不再接受取数',async()=>{
  const last=new File(['fake'],'结果.xlsx')
  const abort=new AbortController()
  const bridge=workspaceReview({...task,last,previous:{steps:[{op:'export',from:['s1'],as:'xlsx'}]}},
    {...context,last:'xlsx'},abort.signal)
  expect(bridge.sheet).toBe(true)
  await expect(bridge.handle({type:'read',columns:['手机号'],link:''},vi.fn())).rejects.toThrow()
  abort.abort()
  await expect(bridge.handle({type:'read',columns:['名称'],link:''},vi.fn())).rejects.toThrow()
  expect(readSnapshot).not.toHaveBeenCalled()
})
