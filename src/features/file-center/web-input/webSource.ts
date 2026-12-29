import {linksIn,type Snapshot} from '../webInput'
import type {Block,DocumentData} from './webDocument'
import {tooLarge} from './webTable'

const desk='https://pingxingxian.space'
const unavailable='这个网站暂时无法直接读取，可以复制网页内容后添加。'
const bad='请检查网址是否完整。'
const blocked='仅支持读取公开的 HTTPS 网页。'
const timeout='网页读取超时，请稍后重试。'
const errors:Record<string,string>={
  web_invalid:bad,web_not_public:blocked,web_material_large:tooLarge,
  login:'请先登录平行线，或直接复制网页内容。',
  web_material_empty:'没有读取到网页正文，可以复制页面内容或使用浏览器扩展。',
  timeout,web_timeout:timeout,rate:'读取次数过多，请稍后再试。',
}

export type Page=DocumentData & {page:Snapshot;previous?:Snapshot;changed?:boolean}
export type Link={url:string;error?:string;previous?:Snapshot}
export type PageResult=Link & {doc?:Page}

/** 浏览器端只做告知与初筛。最终是否可访问由服务端逐跳检查，敏感参数不进入核对窗口。 */
export function candidates(text:string,refresh?:Snapshot[]):Link[] {
  const raw=refresh?.map(item=>item.url)??linksIn(text).links
  const links=new Map<string,Link>()
  for (const value of raw) {
    if (value.length>4096 || !/^https?:\/\/[^/?#]/i.test(value)) {
      links.set(value,{url:value.split(/[?#]/)[0].slice(0,120),error:bad})
      continue
    }
    try {
      const url=new URL(value)
      url.hash=''
      const forbidden=url.protocol!=='https:'||url.port||url.username||url.password||
        !url.host.includes('.')||url.host.endsWith('.local')||/^[\d.]+$/.test(url.hostname)||
        [...url.searchParams.keys()].some(key=>/token|secret|sign|credential|password|session|auth|key|ticket|jwt|cookie|^(code|pwd|sid|access|sig|pass)$/i.test(key))
      if (forbidden || value.includes('\\')) links.set(value,{url:url.host,error:blocked})
      else if(url.href.length>4096) links.set(value,{url:url.host,error:bad})
      else links.set(url.href,{url:url.href,previous:refresh?.find(item=>item.url===url.href)})
    } catch {links.set(value,{url:value.split(/[?#]/)[0].slice(0,120),error:bad})}
  }
  return [...links.values()]
}

type WireBlock={type:'heading'|'paragraph';text:string}|{type:'table';rows:string[][];header_rows:number;merged:boolean}|{type:'list';items:string[]}

/** 按原行、原段落保留快照，变动对照不把新旧结果混到同一份统计表。 */
function project(raw:{source:string;title:string;blocks:WireBlock[]},entry:Link):Page {
  if(typeof raw.title!=='string'||raw.title.length>240||!Array.isArray(raw.blocks)||raw.blocks.length>5000||
     typeof raw.source!=='string'||new URL(raw.source).protocol!=='https:') throw new Error('shape')
  const blocks:Block[]=[],parts:string[]=[],lines:string[]=[]
  let tables=0,lists=0,heading='',volume=0,cells=0
  for (const block of raw.blocks) {
    if(block.type==='table') {
      const {rows,header_rows:header}=block
      const width=rows[0]?.length
      cells+=width*rows.length
      if(++tables>20||!width||width>100||cells>500000||!Number.isInteger(header)||header<0||header>=rows.length||
         !rows.every(row=>Array.isArray(row)&&row.length===width&&row.every(s=>typeof s==='string'))) throw new Error('shape')
      const title='表格 '+tables+(heading?' · '+heading.slice(0,45):'')
      blocks.push({kind:'table',title,table:{rows,header,review:block.merged||header!==1}})
      lines.push(title)
      for(const row of rows) {
        for(const cell of row) volume+=cell.length
        lines.push(row.join('\t'))
      }
    } else if(block.type==='list') {
      if(!Array.isArray(block.items)||!block.items.every(s=>typeof s==='string')) throw new Error('shape')
      const rows=block.items.map((item,i)=>[String(i+1),item])
      const text=block.items.join('\n')
      parts.push(text);lines.push(text);volume+=text.length
      blocks.push({kind:'list',title:'列表 '+(++lists),table:{rows:[['序号','内容'],...rows],header:1,review:false}})
    } else {
      if(!['paragraph','heading'].includes(block.type)||typeof block.text!=='string') throw new Error('shape')
      if(block.type==='heading') heading=block.text
      parts.push(block.text)
      lines.push(block.text)
      volume+=block.text.length
    }
    if(volume>200000) throw new Error('shape')
  }
  if(parts.length) blocks.unshift({kind:'text',title:'正文',text:parts.join('\n\n')})
  if (!blocks.length) throw new Error('empty')
  const captured=Date.now()
  const title=raw.title||new URL(raw.source).host
  const page={url:entry.url,body:lines.join('\n'),title,captured}
  const previous=entry.previous
  const changed=previous&&(previous.body!==page.body||previous.title!==title)
  if (changed) {
    const before=previous.body.split('\n'),after=page.body.split('\n')
    const differences:string[]=[]
    if(previous.title!==title) differences.push('标题：'+previous.title+' → '+title)
    for(let i=0;i<Math.max(before.length,after.length);i++) {
      if(before[i]!==after[i]) differences.push('第 '+(i+1)+' 行\n− '+(before[i]??'')+'\n+ '+(after[i]??''))
    }
    blocks.push({kind:'text',title:'与上一版的差异',text:differences.join('\n\n')})
  }
  return {captured,title,source:raw.source,blocks,page,previous,changed}
}

/** 通过固定主站专用弹窗核对。未点击确认、换号、任务结束或弹窗被拦截时不发起网络读取。 */
export function readPages(batch:Link[],signal:AbortSignal,receive:(index:number,result:PageResult)=>void) {
  if(signal.aborted||batch.length<1||batch.length>10||batch.some(item=>item.error)) throw new Error(bad)
  let opened:Window|null
  try {opened=window.open(desk+'/desk/#web-material-review-v1','_blank')}
  catch {throw new Error('未连接工作台。请检查弹窗权限和两站版本。')}
  if(!opened) throw new Error('未连接工作台。请检查弹窗权限和两站版本。')
  const popup=opened
  return new Promise<void>((resolve,reject)=>{
    const started=Date.now()
    const seen=new Set<number>()
    let port:MessagePort|undefined,confirmed=false,finished=false
    function stop(reason='') {
      if(finished)return
      finished=true
      window.clearInterval(timer)
      window.removeEventListener('message',connect)
      window.removeEventListener('pagehide',cancel)
      signal.removeEventListener('abort',cancel)
      port?.postMessage(reason?'close':'received')
      port?.close()
      if (reason) reject(new Error(reason))
      else resolve()
    }
    function cancel(){stop('已取消。')}
    function connect(event:MessageEvent) {
      if(port||event.origin!==desk||event.source!==popup||event.data!=='pingx-web-read-ready-v1'||event.ports.length!==1)return
      port=event.ports[0]
      port.onmessageerror=()=>stop(unavailable)
      port.onmessage=({data})=>{
        if(finished||!port||signal.aborted) return
        if (data==='closed') return cancel()
        if (data==='confirm'&&!confirmed&&!popup.closed) {
          confirmed=true;port.postMessage('continue');return
        }
        if(data==='complete'&&confirmed&&seen.size===batch.length) return stop()
        const i=data?.index
        if(!confirmed||data?.type!=='page'||!Number.isInteger(i)||!batch[i]||seen.has(i)) return stop(unavailable)
        seen.add(i)
        const entry=batch[i]
        if(!data.document) {
          receive(i,{...entry,error:typeof data.error==='string'&&Object.hasOwn(errors,data.error)?errors[data.error]:unavailable})
          return
        }
        try {receive(i,{...entry,doc:project(data.document,entry)})}
        catch {receive(i,{...entry,error:unavailable})}
      }
      port.postMessage(batch.map(item=>item.url))
    }
    const timer=window.setInterval(()=>{
      if(popup.closed) cancel()
      else if(Date.now()-started>(port?300000:20000)) stop(timeout)
    },500)
    window.addEventListener('message',connect)
    window.addEventListener('pagehide',cancel)
    signal.addEventListener('abort',cancel,{once:true})
  })
}
