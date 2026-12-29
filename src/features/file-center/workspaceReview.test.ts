import { expect, it, vi } from 'vitest'
import { appendChange, completed, listFormat, reformat, repeatContext } from './workspaceRepeat'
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

const read={steps:[{op:'collect' as const,from:['f1']},{op:'items' as const,from:['s1'],columns:['名称'],link:''}]}
const action={steps:[['result',['名称'],'']],format:'list',title:'核对',sections:[['项目',1]],todo:null,end:true}

it('重做只接受已交付的完整计划，换批后不能扩大读取范围，旧结构和原件不跨窗',async()=>{
  const review=workspaceReview(task,context,new AbortController().signal)
  vi.mocked(executeTask).mockResolvedValueOnce({text:'',items,plan:read})
  await review.handle({type:'read',decision:read},vi.fn())
  expect(review.rerun).toBeUndefined()
  await review.handle({...delivered,plan:action},vi.fn())
  const files=[new File(['新内容'],'新.xlsx')]
  const next=repeatContext(review.rerun,files,'')!
  expect(next).toEqual({...context,formats:['xlsx']})
  expect(repeatContext(review.rerun,[new File(['内容'],'新.json')],'同样处理')).toBeUndefined()
  expect(repeatContext(review.rerun,files,'这次只要第二页')).toBeUndefined()
  expect(JSON.stringify(review.rerun)).not.toContain('私密文件名')
  const replay=workspaceReview({...task,files,text:''},next,new AbortController().signal,review.rerun)
  await expect(replay.handle({type:'read',columns:['电话'],link:''},vi.fn())).rejects.toThrow()
  expect(completed({...delivered,plan:{...action,steps:[['result',['电话'],'']]}},read,false,context,task.files)).toBeUndefined()
})

it('未明确重做不能沿用去重或并集；没有新要求不代表用户同意删行',()=>{
  for (const step of [['unique',1,'title'],['combine',1,2,'url','union']]) {
    const spec=completed({...delivered,plan:{...action,steps:[...action.steps,step]}},read,false,context,task.files)
    expect(repeatContext(spec,task.files,'')).toBeUndefined()
    expect(repeatContext(spec,task.files,'同样处理')).toEqual(context)
  }
})

it('纯另存才使用上次的清单，不能吞掉新条件、否定和选页要求',()=>{
  const joint={delivery:readDelivery(delivered,items)}
  expect(listFormat('把刚才的清单导出 PDF',joint)).toBe('pdf')
  expect(listFormat('再另存为 Word',joint)).toBe('word')
  for(const text of ['不要转 PDF','排除已读后另存 PDF','只保留第 1 页','怎么转 PDF？'])
    expect(listFormat(text,joint)).toBeUndefined()
})

it('追加调整仅保留执行计划，另存只影响最后一轮，任意一步去重都不允许静默换批',()=>{
  const base=completed({...delivered,plan:action},read,false,context,task.files)
  const plan={...base!.actions,steps:[['previous',1],['sort',1,'title','desc']],sections:[['降序',2]]}
  const revised=appendChange(base,['用户：按标题降序','助手：私人内容'],plan)!
  const next=appendChange(revised,['用户：按标题去重'],{...plan,steps:[['previous',1],['unique',1,'title']]})!
  const last=reformat(next,'pdf')!
  expect(last.changes?.map(step=>step.plan.format)).toEqual(['list','pdf'])
  expect(last.actions.format).toBe('list')
  expect(next.changes?.at(-1)?.plan.format).toBe('list')
  expect(JSON.stringify(last)).not.toMatch(/私人内容|私密文件名/)
  expect(repeatContext(revised,task.files,'')).toEqual(context)
  expect(repeatContext(last,task.files,'')).toBeUndefined()
  expect(repeatContext(last,task.files,'同样处理')).toEqual(context)
  for(const op of ['earlier','bookmarks','result','extract']) {
    expect(appendChange(base,['用户：调整'],{...plan,steps:[['previous',1],[op,1]]})).toBeUndefined()
  }
})

it('变更后再次重做只收齐全的回执；前一版的返回协议不会被当成新成品',async()=>{
  const base=completed({...delivered,plan:action},read,false,context,task.files)!
  const repeat=appendChange(base,['用户：只取第一项'],{...base.actions,title:'精选',steps:[['previous',1,1]]})!
  for(const applied of [undefined,0,1]) {
    const bridge=workspaceReview({...task,text:''},context,new AbortController().signal,repeat)
    vi.mocked(executeTask).mockResolvedValueOnce({text:'',items,plan:read})
    await bridge.handle({type:'read',columns:['名称'],link:''},vi.fn())
    const result=bridge.handle({...delivered,title:'精选',plan:action,applied},vi.fn())
    if (applied===1) {
      await expect(result).resolves.toMatchObject({text:'精选'})
      expect(bridge.rerun).toEqual(repeat)
    } else await expect(result).rejects.toThrow()
  }
})

it('位置不足时可改本批标题，空清单只发追问，两种情况均不覆盖原计划',async()=>{
  const base=completed({...delivered,plan:action},read,false,context,task.files)!
  const repeat=appendChange(base,['用户：取第二项'],{...base.actions,title:'第二项',steps:[['previous',1,2]]})!
  for (const empty of [true,false]) {
    const bridge=workspaceReview({...task,text:''},context,new AbortController().signal,repeat)
    vi.mocked(executeTask).mockResolvedValueOnce({text:'',items:empty?[]:items,plan:read})
    await bridge.handle({type:'read',columns:['名称'],link:''},vi.fn())
    const result=await bridge.handle({...delivered,title:empty?'第二项':'第 1 项',groups:[{name:'项目',rows:empty?[]:[0]}],
      plan:action,applied:empty?undefined:1,empty,adjusted:!empty},vi.fn())
    expect(result?.text).toBe(empty?'这批没有符合条件的项目。要换一批文件，还是调整条件？':'第 1 项')
    expect(bridge.rerun).toEqual(repeat)
  }
})
