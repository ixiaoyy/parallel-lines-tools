// 主体节点选择逻辑改编自 MCP SuperAssistant v0.7.3，见 LICENSE-UPSTREAM-MIT.txt。
export type Mode = 'selection' | 'article' | 'table' | 'list'
export type Snapshot = {
  mode:Mode; title:string; host:string; link:string; captured:number
  text:string; rows:string[][]; header:boolean; index:number; count:number; overflow:boolean
}

/** 只在用户点开扩展的顶层页执行。Chrome 会单独序列化函数，不能依赖外层导入。 */
export function capture(mode:Mode, index:number): Snapshot | null {
  if (!/^https?:$/.test(location.protocol) || !document.body) return null
  const url=new URL(location.href)
  url.username='';url.password='';url.search='';url.hash=''
  const page:Snapshot={mode,index,count:0,title:document.title.trim().slice(0,160),
    host:url.host,link:url.href,captured:Date.now(),text:'',rows:[],header:false,overflow:false}
  const excluded='script,style,noscript,svg,iframe,template,form,input,select,textarea,button,option,object,embed,canvas,video,audio,[hidden],[inert],[aria-hidden="true"],[role="textbox"],[role="searchbox"]'
  let budget=60000
  let length=0

  // 不从整页 textContent 或表单值拼正文。根节点外的隐藏祖先也必须参与判断。
  function hidden(el:Element):boolean {
    if (el.matches(excluded) || (el as HTMLElement).isContentEditable) return true
    const css=getComputedStyle(el)
    return css.display==='none'||css.visibility!=='visible'||css.opacity==='0'||css.contentVisibility==='hidden'||
      (css.clipPath==='inset(50%)'||css.clip==='rect(0px, 0px, 0px, 0px)')
  }
  function allowed(el:Element) {
    for(let p:Element|null=el;p;p=p.parentElement) {
      if (--budget<0) { page.overflow=true; return false }
      if (hidden(p)) return false
    }
    return true
  }

  /** 逐节点读取实际布局中的文字，保留自然分段；选区只取相交部分。 */
  function visibleText(root:Node, range?:Range, omit?:string) {
    const parent=root.nodeType===Node.ELEMENT_NODE?root as Element:root.parentElement
    if (!parent || !allowed(parent)) return ''
    const parts:string[]=[]
    let previous:Element|null=null
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
      acceptNode(node) {
        if (--budget<0) throw new RangeError('node budget')
        if (range&&!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT
        if (node instanceof Element && (hidden(node)||omit&&node.matches(omit))) return NodeFilter.FILTER_REJECT
        return NodeFilter.FILTER_ACCEPT
      }
    })
    let node:Node|null=root
    while (node&&!page.overflow) {
      if (node instanceof HTMLBRElement) parts.push('\n')
      if (node instanceof Text && node.parentElement) {
        const start=range?.startContainer===node?range.startOffset:0
        const end=range?.endContainer===node?range.endOffset:node.length
        const span=document.createRange()
        span.setStart(node,start);span.setEnd(node,end)
        if (!span.collapsed&&span.getClientRects().length) {
          const raw=node.data.slice(start,end)
          const line=raw.replace(/[ \t\r\n]+/g,' ')
          const block=node.parentElement.closest('p,div,li,td,th,blockquote,pre,h1,h2,h3,h4,h5,h6,section,article')
          if (block!==previous&&parts.length) parts.push('\n')
          previous=block
          parts.push(line)
          length+=line.length
          if (length>20000) page.overflow=true
        }
      }
      node=walker.nextNode()
    }
    return parts.join('').replace(/ *\n[ \n]*/g,'\n').trim()
  }

  try {
    if (mode==='selection') {
      const sel=window.getSelection()
      if (sel && !sel.isCollapsed && sel.rangeCount) {
        const range=sel.getRangeAt(0)
        page.text=visibleText(range.commonAncestorContainer,range)
      }
    } else if (mode==='article') {
      const articles=document.querySelectorAll('article')
      const main=document.querySelector('main,[role="main"]')
      const root=articles.length===1&&allowed(articles[0])?articles[0]:main&&allowed(main)?main:document.body
      page.text=visibleText(root,undefined,'nav,header,footer,aside,[role="navigation"]')
    } else {
      const targets:Element[]=[]
      const elements=document.querySelectorAll(mode==='table'?'table':'ul,ol')
      for (const el of elements) {
        if (page.overflow) break
        if (el.closest('nav,footer,[role="navigation"]')||!allowed(el)||!el.getClientRects().length) continue
        targets.push(el)
      }
      page.count=targets.length
      const root=targets[index]
      if (root instanceof HTMLTableElement) {
        // 以可见单元格占用的网格定位。合并格仅在起始位置保留值，覆盖位置留空。
        const spans:number[]=[]
        let width=0
        for (const tr of root.rows) {
          if (page.overflow) break
          if (hidden(tr)||!tr.getClientRects().length) continue
          const row:string[]=[]
          const rowNo=page.rows.length
          let col=0
          for (const cell of tr.cells) {
            if (hidden(cell)||!cell.getClientRects().length) continue
            while (spans[col]>rowNo) col++
            if (col+cell.colSpan>100) {page.overflow=true;break}
            const text=visibleText(cell,undefined,'table')
            if (rowNo===0 && cell.tagName==='TH') page.header=true
            row[col]=text
            const until=cell.rowSpan?rowNo+cell.rowSpan:rowNo+(tr.parentElement?.children.length??1)-tr.sectionRowIndex
            for (let n=0;n<cell.colSpan;n++) spans[col++]=until
          }
          if (!col) continue
          width=Math.max(width,col)
          page.rows.push(row)
          if (page.rows.length*width+length>20000) page.overflow=true
        }
        page.rows=page.rows.map(row=>Array.from({length:width},(_,i)=>row[i]??''))
      } else if (root) {
        for (const li of root.children) {
          if (page.overflow) break
          if (li.tagName!=='LI') continue
          const text=visibleText(li,undefined,'ul,ol')
          if (text) page.rows.push([String(page.rows.length+1),text])
          if (page.rows.length*2+length>20000) page.overflow=true
        }
      }
    }
  } catch(error) {
    if (!(error instanceof RangeError)) throw error
    page.overflow=true
  }
  // 任何超限都交给用户缩小范围，绝不把前缀伪装成全文。
  if (page.overflow) { page.rows=[];page.text='' }
  return page
}
