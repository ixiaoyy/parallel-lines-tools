// 仅在平行线顶层页面配对。来源网页不常驻脚本，只有点开弹窗后才临时提取。
if (window===window.top && (location.pathname==='/' ||
    location.origin==='https://pingxingxian.space' && ['/desk','/desk/'].includes(location.pathname))) {
  let channel:MessagePort|undefined
  let session='', allowedUntil=0, expires=0, timer=0
  let pending:{id:string;reply:(result:unknown)=>void;timeout:number}|undefined
  const mark=()=>document.documentElement.setAttribute('data-pingx-clip','1')
  if (document.documentElement) mark()
  else document.addEventListener('DOMContentLoaded',mark,{once:true})

  /** 通知旧页面和后台撤销，回包丢失时不能把材料当成未添加。 */
  function detach(notify=true) {
    clearTimeout(timer)
    if (pending) {
      clearTimeout(pending.timeout)
      pending.reply({status:'unknown'})
      pending=undefined
    }
    channel?.postMessage({type:'stop'})
    channel?.close()
    channel=undefined
    if(session && notify) {
      void chrome.runtime.sendMessage({type:'release',session}).catch(()=>{
        // 扩展重载后旧脚本已无后台；移除入口，不能继续使用旧端口。
        document.documentElement.removeAttribute('data-pingx-clip')
      })
    }
    session=''
  }
  window.addEventListener('pagehide',()=>detach())
  document.addEventListener('click',event=>{
    if(event.isTrusted && event.target instanceof Element && event.target.closest('button[data-px-receive]'))
      allowedUntil=Date.now()+5000
  },true)

  window.addEventListener('message',async event=>{
    if(event.source!==window||event.origin!==location.origin||event.data!=='pingx-clip-connect-v1'||
       event.ports.length!==1||Date.now()>allowedUntil) return
    allowedUntil=0
    detach()
    const port=event.ports[0]
    channel=port
    port.onmessage=({data})=>{
      if(channel!==port) return
      if(data==='close') return detach()
      if(pending && data?.id===pending.id && data.session===session) {
        clearTimeout(pending.timeout)
        pending.reply({status:data.status==='ok'?'ok':'expired'})
        pending=undefined
      }
    }
    port.onmessageerror=()=>{if (channel===port) detach()}
    try {
      const result=await chrome.runtime.sendMessage({type:'register'})
      if(channel!==port) {
        if(result?.target) await chrome.runtime.sendMessage({type:'release',session:result.target.session})
        return
      }
      if(!result?.target) return detach(false)
      session=result.target.session
      expires=result.target.until
      timer=window.setTimeout(()=>detach(),Math.max(0,expires-Date.now()))
      port.postMessage({type:'ready',session,expires})
    } catch { if(channel===port) detach(false) }
  })

  chrome.runtime.onMessage.addListener((data,sender,reply)=>{
    if (sender.id!==chrome.runtime.id||!session||data?.session!==session||!channel||Date.now()>=expires) {
      reply({status:'expired'})
      return
    }
    if (data.type==='revoked') {
      detach(false)
      reply({status:'ok'})
      return
    }
    if (data.type==='ping') {reply({status:'ok'});return}
    if (data.type!=='deliver'||pending||Date.now()>=data.deadline) {reply({status:'expired'});return}
    const timeout=window.setTimeout(()=>{
      pending=undefined
      reply({status:'unknown'})
    },Math.max(0,data.deadline-Date.now()))
    pending={id:data.id,reply,timeout}
    // 只在用户选择的草稿页创建只读附件快照，不把正文拼接为聊天指令。
    const {name,content,captured,host,kind}=data.material
    const type=kind==='selection'||kind==='article'?'text/plain':'text/csv'
    const file=new File([content],name,{type,lastModified:captured})
    channel.postMessage({type:'attachment',file,host,id:data.id,session,deadline:data.deadline})
    return true
  })
}
