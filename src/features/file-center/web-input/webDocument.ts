import type {MaterialInput,Attachment} from '../webInput'
import {htmlGrid,textGrid,outputGrid,csv,notTable,tooLarge,type Table} from './webTable'

export type Block={kind:'text'|'list'|'table';title:string;text?:string;table?:Table}
export type DocumentData={title:string;source:string;blocks:Block[];captured:number;warning?:string}
export const emptyDrop='没有读取到可用内容，可以重新选择后拖入。'
export const noBody='没有读取到网页正文，可以复制页面内容或使用浏览器扩展。'

/** 仅遍历脱离页面的模板节点；不挂入文档，也不跟随任何图片或链接。 */
function bodyText(root:Element|DocumentFragment,skipTables=false) {
  const parts:string[]=[]
  function visit(node:Node,depth:number) {
    if(depth>100) throw new Error(tooLarge)
    if (node.nodeType===3) {parts.push(node.textContent??'');return}
    const tag=(node as Element).tagName??''
    if(skipTables&&tag==='TABLE') return
    const block=/^(DIV|P|H[1-6]|BR|LI|TR|UL|OL|SECTION|ARTICLE|BLOCKQUOTE)$/.test(tag)
    if(block&&parts.length) parts.push('\n')
    for(const child of node.childNodes) visit(child,depth+1)
    if(block&&tag!=='BR') parts.push('\n')
    if(tag==='TD'||tag==='TH') parts.push('\t')
  }
  visit(root,0)
  return parts.join('').replace(/[ \t]*\n{2,}/g,'\n').trim()
}

/** 文字和结构分别保留，表格识别失败仍允许用户明确改选纯文本。 */
export function localDocument(input:MaterialInput):DocumentData {
  const {text,html}=input
  if(html.length>5*1024*1024||text.length>100000) throw new Error(tooLarge)
  const doc:DocumentData={title:input.drop?'拖入摘录':'粘贴摘录',source:'',captured:Date.now(),blocks:[]}
  let body=text,plain=text
  const tables:Block[]=[]
  if(html) {
    const template=document.createElement('template')
    template.innerHTML=html
    const tree=template.content
    if (tree.querySelectorAll('*').length>100000) throw new Error(tooLarge)
    tree.querySelectorAll('script,style,noscript,form,input,textarea,select,button,iframe,object,embed,template,svg,canvas,[hidden],[aria-hidden="true"]').forEach(node=>node.remove())
    tree.querySelectorAll<HTMLElement>('[style]').forEach(el=>{
      if(el.style.display==='none'||el.style.visibility==='hidden'||el.style.opacity==='0') el.remove()
    })
    for(const br of tree.querySelectorAll('br')) br.replaceWith('\n')
    // Excel 会把整表样式放在剪贴板的 head 中，保留单元格实际显示文本而非公式属性。
    tree.querySelectorAll('link,meta,title').forEach(node=>node.remove())
    doc.title=tree.querySelector('h1,h2')?.textContent?.trim().slice(0,80)||doc.title
    const found=tree.querySelectorAll('table')
    if(found.length>20) throw new Error(tooLarge)
    for (const el of found) {
      try {
        if(el.querySelector('table')) throw new Error(notTable)
        const table=htmlGrid(el,node=>bodyText(node))
        tables.push({kind:'table',title:el.caption?.textContent?.trim()||'表格 '+(tables.length+1),table})
      } catch(error) {
        if(error instanceof Error && error.message===tooLarge) throw error
        doc.warning=notTable
      }
    }
    const lists=tree.querySelectorAll('ol,ul')
    for(const list of lists) {
      if(list.closest('table')||list.parentElement?.closest('ol,ul')) continue
      if(tables.length>=20) throw new Error(tooLarge)
      const entries=Array.from(list.children).filter(n=>n.tagName==='LI').map(n=>bodyText(n)).filter(Boolean)
      if(entries.length) tables.push({kind:'list',title:'列表 '+(tables.filter(x=>x.kind==='list').length+1),
        table:{rows:[['序号','内容'],...entries.map((item,i)=>[String(i+1),item])],header:1,review:false}})
    }
    plain ||= bodyText(tree)
    body=bodyText(tree,true)||(!found.length?plain:'')
  }
  if(!tables.length && !doc.warning) {
    try {
      const table=textGrid(plain)
      if(table) tables.push({kind:'table',title:'表格 1',table})
    } catch(error) {
      if(error instanceof Error&&error.message===tooLarge) throw error
      doc.warning=notTable
    }
  }
  if (body.length>100000||plain.length>100000||tables.length>20) throw new Error(tooLarge)
  doc.blocks.push(...tables)
  if(plain.trim()) doc.blocks.push({kind:'text',title:tables.length?'纯文本':'正文',text:plain})
  if(body.trim() && body!==plain && tables.length) doc.blocks.push({kind:'text',title:'段落（不含表格）',text:body})
  if(!doc.blocks.length) throw new Error(input.drop?emptyDrop:notTable)
  return doc
}

/** 核准后才生成一次性附件；来源标签不含路径、查询参数或原始 HTML。 */
export function materialFile(doc:DocumentData,block:Block,depth:number):Attachment {
  const content=block.table?csv(outputGrid(block.table,depth)):block.text
  if(!content?.trim()) throw new Error(notTable)
  const slug=(doc.title+' · '+block.title).replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,96)
  const name=slug+' · '+crypto.randomUUID().slice(0,8)+(block.table?'.csv':'.txt')
  const file=new File([content],name,{type:block.table?'text/csv':'text/plain',lastModified:doc.captured})
  if(file.size>5*1024*1024) throw new Error(tooLarge)
  const origin=doc.source?new URL(doc.source).host:doc.title.startsWith('拖入')?'拖入':'粘贴'
  return {file,label:'网页 · '+origin+' · '+new Date(doc.captured).toLocaleString('sv-SE').replaceAll('/','-')+'/'+name}
}
