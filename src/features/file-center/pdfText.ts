import {
  beginText, endText, PDFHexString, popGraphicsState, pushGraphicsState,
  setFontAndSize, setTextMatrix, setTextRenderingMode, showText, TextRenderingMode,
  type PDFPage, type PDFRef,
} from 'pdf-lib'

/** 每一行来自同一次实际绘制。坐标、字号、宽度均为画布像素，不再从原文件或模型生成额外文字。 */
export type PrintedLine={text:string;x:number;y:number;size:number;width:number;advances:number[]}

const hex=(n:number)=>n.toString(16).padStart(2,'0')

/** 按 Unicode 码点映射 UTF-16BE，保留代理对。字体只提供字宽，图形由同页的高清画布提供。 */
function selectionFont(page:PDFPage,chars:string[],widths:number[]) {
  const context=page.doc.context
  const procedures:Record<string,PDFRef>={}
  const byWidth=new Map<number,PDFRef>()
  const names:string[]=[]
  const map=[
    '/CIDInit /ProcSet findresource begin','12 dict begin','begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /LocalText def','/CMapType 2 def','1 begincodespacerange','<01> <FF>','endcodespacerange',
  ]
  for(let i=0;i<chars.length;i++) {
    const name='g'+(i+1)
    names.push(name)
    const width=widths[i]
    if (!byWidth.has(width)) byWidth.set(width,context.register(context.flateStream(width+' 0 d0')))
    procedures[name]=byWidth.get(width)!
    if(i%100===0) map.push(Math.min(100,chars.length-i)+' beginbfchar')
    const utf16=chars[i].split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')
    map.push('<'+hex(i+1)+'> <'+utf16+'>')
    if(i%100===99 || i===chars.length-1) map.push('endbfchar')
  }
  map.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end')
  const font=context.obj({
    Type:'Font',Subtype:'Type3',FontBBox:[0,-200,1000,800],FontMatrix:[0.001,0,0,0.001,0,0],
    CharProcs:procedures,Resources:{},Encoding:{Type:'Encoding',Differences:[1,...names]},
    FirstChar:1,LastChar:chars.length,Widths:widths,
    ToUnicode:context.register(context.flateStream(map.join('\n'))),
  })
  return page.node.newFontDictionary('Line',context.register(font))
}

/** 仅为工作台的最终交付建立文字层。每页分批建立字符表，不限制整份文档的中文种类。 */
export function addSelection(page:PDFPage,lines:PrintedLine[],scale:number) {
  const glyphs=new Map<string,number>()
  const chars:string[]=[],widths:number[]=[]
  const encoded=lines.map(line=>{
    const codes=Array.from(line.text,(char,i)=>{
      const width=Math.round(line.advances[i]*1000/line.size)
      const key=char+':'+width
      if (!glyphs.has(key)) {
        glyphs.set(key,chars.length)
        chars.push(char)
        widths.push(width)
      }
      return glyphs.get(key)!
    })
    return {line,codes}
  })
  const fonts=[]
  for(let i=0;i<chars.length;i+=255)
    fonts.push(selectionFont(page,chars.slice(i,i+255),widths.slice(i,i+255)))
  page.pushOperators(pushGraphicsState(),beginText(),setTextRenderingMode(TextRenderingMode.Invisible))
  for (const {line,codes} of encoded) {
    const span=codes.reduce((sum,code)=>sum+widths[code],0)*line.size/1000
    if (!span) continue
    // 整行缩放与浏览器实际排版对齐，换字体时延用当前文字位置。
    page.pushOperators(setTextMatrix(line.width/span,0,0,1,line.x/scale,page.getHeight()-line.y/scale))
    for (let i=0;i<codes.length;) {
      const index=Math.floor(codes[i]/255)
      let run=''
      while(i<codes.length && Math.floor(codes[i]/255)===index) run+=hex(codes[i++]%255+1)
      page.pushOperators(setFontAndSize(fonts[index],line.size/scale),showText(PDFHexString.of(run)))
    }
  }
  page.pushOperators(endText(),popGraphicsState())
}
