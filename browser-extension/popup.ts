import {capture,type Mode,type Snapshot} from './capture.js'
import {materialFor,names,notices,type Material,type Target,type Failure} from './material.js'

const element=(id:string)=>document.getElementById(id)!
const button=element('add') as HTMLButtonElement
const header=element('titles') as HTMLInputElement
const cite=element('cite') as HTMLInputElement
const index=element('index') as HTMLSelectElement
const modes=Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-mode]'))
const delivery=crypto.randomUUID()
let target:Target|undefined
let tabId:number
let documentId:string|undefined
let source:Snapshot|undefined
let approved:Material|undefined
let finished=false
let serial=0

/** 弹窗只显示纯文本，禁止把来源站 HTML、事件或指令带入扩展。 */
function status(message:string) {
  element('status').textContent=message
}
function inactive(reason:Failure) {
  element('editor').hidden=true
  element('target').textContent='平行线'
  element('target').classList.remove('live')
  element('guide-note').textContent=notices[reason]
  element('guide').hidden=false
  status('')
}

function draw() {
  if(!source||finished) return
  const area=element('preview')
  area.replaceChildren()
  area.scrollTo(0,0)
  element('url').hidden=!cite.checked
  element('url').textContent=cite.checked?source.link:''
  const result=materialFor(source,header.checked,cite.checked,delivery)
  button.disabled=true
  approved=undefined
  element('format').textContent=''
  element('summary').textContent=''
  if(typeof result==='string') {
    const note=document.createElement('pre')
    note.textContent=notices[result]
    area.append(note)
    status('')
    return
  }
  const {material,grid}=result
  if(grid) {
    const table=document.createElement('table')
    for(const [n,row] of grid.entries()) {
      const tr=table.insertRow()
      for(const cell of row) {
        const field=document.createElement(n?'td':'th')
        field.textContent=cell
        tr.append(field)
      }
    }
    area.append(table)
    element('summary').textContent=(grid.length-1)+' 行数据 · '+grid[0].length+' 列'
  } else {
    const text=document.createElement('pre')
    text.textContent=material.content
    area.append(text)
    element('summary').textContent=material.content.length.toLocaleString('zh-CN')+' 字符'
  }
  element('format').textContent=grid?'CSV 表格':'TXT 文本'
  approved=material
  button.disabled=false
  status('')
}

/** 弹窗首次读取选区，未选中时显示正文；后续切换只读取同一个页面文档。 */
async function read(mode:Mode,number=0,initial=false) {
  const turn=++serial
  approved=undefined
  source=undefined
  button.disabled=true
  modes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)))
  status('正在读取…')
  try {
    const [response]=await chrome.scripting.executeScript({
      target:documentId?{tabId,documentIds:[documentId]}:{tabId},
      func:capture,args:[mode,number]
    })
    if(turn!==serial||finished) return
    if(!response?.result||!response.documentId) throw new Error('blocked')
    documentId=response.documentId
    const page=response.result
    if(initial&&!page.text&&!page.overflow) return void read('article')
    source=page
    element('editor').hidden=false
    element('title').textContent=page.title||page.host
    element('host').textContent=page.host
    element('options').hidden=mode!=='table'&&mode!=='list'||!page.count
    element('header-option').hidden=mode!=='table'
    header.checked=page.header
    cite.checked=false
    index.replaceChildren()
    for(let n=0;n<page.count;n++) index.add(new Option(names[mode]+' '+(n+1)+' / '+page.count,String(n)))
    index.value=String(number)
    draw()
  } catch {
    if (turn!==serial||finished) return
    element('editor').hidden=true
    status(notices.blocked)
  }
}

async function start() {
  try {
    const result=await chrome.runtime.sendMessage({type:'target'})
    if(result?.status!=='ok'||!result.target) return inactive(result?.status==='expired'?'expired':'missing')
    target=result.target
    if (!target) return
    element('target').textContent=target.destination+' · '+target.session.slice(0,4).toUpperCase()
    element('target').classList.add('live')
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
    if(!tab?.id||!tab.url||!/^https?:/.test(tab.url)) return status(notices.blocked)
    tabId=tab.id
    await read('selection',0,true)
  } catch {status(notices.blocked)}
}

/** 每次打开弹窗最多确认一次。回执不明时保留预览，不要求用户盲目重发。 */
async function send() {
  if(!target||!approved||finished) return
  if(target.until<=Date.now()) return inactive('expired')
  finished=true
  for (const control of [...modes,header,cite,index,button]) control.disabled=true
  status('正在添加…')
  const result=await chrome.runtime.sendMessage({type:'deliver',session:target.session,id:delivery,material:approved})
    .catch(()=>({status:'unknown'}))
  if (result?.status==='expired') return inactive('expired')
  if(result?.status!=='ok') return status(notices.unknown)
  element('editor').hidden=true
  element('done').hidden=false
  element('receipt').textContent=approved.name+' · 可继续在其他页面添加材料。'
  status('')
}

for(const control of modes) control.onclick=()=>void read(control.dataset.mode as Mode)
index.onchange=()=>{if(source) void read(source.mode,Number(index.value))}
header.onchange=cite.onchange=draw
button.onclick=()=>void send()
element('next').onclick=()=>window.close()
void start()
