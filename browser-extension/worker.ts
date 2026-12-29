import {validMaterial, type Target, type Failure} from './material.js'

type Binding=Target & {tab:number;doc:string}
type Result={status:'ok';target?:Target}|{status:Failure}
type Sender=chrome.runtime.MessageSender

/** 注册仅接受两个站点的顶层接收脚本，标签和文档编号一律从浏览器取得。 */
function site(sender:Sender) {
  if(sender.frameId!==0||!sender.tab?.id||!sender.documentId||!sender.url) return
  const url=new URL(sender.url)
  if(url.origin==='https://pingxingxian.space' && ['/', '/desk/','/desk'].includes(url.pathname)) return '工作台'
  if(url.origin==='https://tools.pingxingxian.space' && url.pathname==='/') return '文件处理中心'
}

/** 只向目标文档投递，不按同域、活动标签或标题猜测接收方。 */
async function forward(to:Binding,message:object):Promise<Result> {
  // 交付后丢失回执与发送前失效必须区分，超时一律不自动重发。
  const sending='material' in message
  let timer:number|undefined
  try {
    const reply=await Promise.race([
      chrome.tabs.sendMessage(to.tab,{...message,session:to.session},{documentId:to.doc}),
      new Promise<undefined>(resolve=>{timer=self.setTimeout(()=>resolve(undefined),5000)})
    ])
    if(reply?.status==='ok') return {status:'ok'}
    if (reply?.status==='expired') return {status:'expired'}
    return {status:sending?'unknown':'expired'}
  } catch {
    // 标签关闭或导航会断开消息端口，发出内容后无法推断是否已收到。
    return {status:sending?'unknown':'expired'}
  } finally {clearTimeout(timer)}
}

async function current():Promise<Binding|undefined> {
  const saved=await chrome.storage.session.get('target')
  const target=saved.target as Partial<Binding>|undefined
  if (!target) return
  if (typeof target.until!=='number'||Date.now()>=target.until||typeof target.doc!=='string'||
      !Number.isInteger(target.tab)||typeof target.session!=='string'||
      !['工作台','文件处理中心'].includes(target.destination??'')) {
    await chrome.storage.session.remove('target')
    return
  }
  return target as Binding
}

async function route(data:Record<string,unknown>,sender:Sender):Promise<Result> {
  const bound=await current()
  const destination=site(sender)
  if (destination) {
    if (data.type==='register') {
      const session=crypto.randomUUID()
      const until=Date.now()+600000
      // 会话存储仅保存短期路由信息，正文、选区、网址和附件均不写入。
      const target:Binding={session,until,destination,tab:sender.tab!.id!,doc:sender.documentId!}
      await chrome.storage.session.set({target})
      if (bound) void forward(bound,{type:'revoked'})
      return {status:'ok',target:{session,destination,until}}
    }
    if (data.type==='release' && bound && bound.tab===sender.tab?.id && bound.doc===sender.documentId &&
        data.session===bound.session) await chrome.storage.session.remove('target')
    return {status:'ok'}
  }
  if (sender.url!==chrome.runtime.getURL('popup.html')) return {status:'blocked'}
  if (!bound) return {status:data.type==='target'?'missing':'expired'}
  const {session,destination:label,until}=bound
  if (data.type==='target') {
    const result=await forward(bound,{type:'ping'})
    if (result.status!=='ok') {
      await chrome.storage.session.remove('target')
      return result
    }
    return {status:'ok',target:{session,destination:label,until}}
  }
  if (data.type!=='deliver'||data.session!==session||typeof data.id!=='string'||
      !/^[a-f0-9-]{36}$/.test(data.id)||!validMaterial(data.material)) return {status:'expired'}
  return forward(bound,{type:'deliver',material:data.material,id:data.id,deadline:Math.min(until,Date.now()+5000)})
}

// 同一扩展串行修改绑定，旧对话的晚到关闭不能清掉刚刚选定的另一份草稿。
let sequence=Promise.resolve()
chrome.runtime.onMessage.addListener((data,sender,reply)=>{
  if (sender.id!==chrome.runtime.id||!data||typeof data!=='object') return
  sequence=sequence.then(()=>route(data,sender)).then(reply,()=>reply({status:data.type==='deliver'?'unknown':'expired'}))
  return true
})
