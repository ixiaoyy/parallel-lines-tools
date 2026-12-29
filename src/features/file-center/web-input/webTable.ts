export type Table = {rows:string[][];header:number;review:boolean}
export const ambiguous='这份表格的行列结构需要确认，请核对后继续。'
export const notTable='暂时无法识别这份表格，可以按纯文本添加。'
export const tooLarge='网页内容超过本次处理范围，请选择需要的部分后添加。'

/** 仅处理本次拿到的单元格文本；不执行公式，也不把日期、金额和编号转成数字。 */
export function htmlGrid(el:HTMLTableElement,read:(node:Element)=>string):Table {
  const rows:string[][]=[]
  let header=0,review=false,width=0
  const active:number[]=[]
  const groupEnds=new Map<Element,number>()
  for(const row of el.rows) if(row.parentElement) groupEnds.set(row.parentElement,row.rowIndex+1)
  for(const row of el.rows) {
    if (rows.length>=25001) throw new Error(tooLarge)
    const values:string[]=[]
    let col=0
    for(const cell of row.cells) {
      while(active[col]>rows.length) col++
      const end=col+cell.colSpan
      if(end>100) throw new Error(tooLarge)
      // 跨行跨列保留占位，不复制原值，避免金额重复计数。
      const until=Math.min(groupEnds.get(row.parentElement!)??el.rows.length,
        cell.rowSpan===0?el.rows.length:rows.length+cell.rowSpan)
      if(cell.colSpan>1||cell.rowSpan!==1) review=true
      values[col]=read(cell)
      for(;col<end;col++) {
        if(active[col]>rows.length) throw new Error(notTable)
        active[col]=until
      }
    }
    if(row.parentElement?.tagName==='THEAD'||header===rows.length&&row.cells.length&&
        Array.from(row.cells).every(c=>c.tagName==='TH')) header++
    width=Math.max(width,col)
    if (width*(rows.length+1)>500000) throw new Error(tooLarge)
    rows.push(values)
  }
  if(!width || width>100) throw new Error(notTable)
  const padded=rows.map(row=>Array.from({length:width},(_,i)=>row[i]??''))
  return {rows:padded,review:review||!header||header>1||rows.some(row=>row.length!==width),header:header===rows.length?0:header||Number(rows.length>1)}
}

/** 制表符与逗号均按带引号的逻辑行扫描；字段内换行、转义和末尾空列原样保留。 */
export function delimited(text:string,sep:string):string[][] {
  const value=text.replace(/^\uFEFF/,'').replace(/\r?\n$/,'')
  const rows:string[][]=[]
  let fields:string[]=[],cell='',quoted=false,ended=false
  for(let i=0;i<=value.length;i++) {
    const c=value[i]
    if(quoted) {
      if(c===undefined) throw new Error(notTable)
      if (c==='"'&&value[i+1]==='"') {cell+='"';i++}
      else if (c==='"') {quoted=false;ended=true}
      else cell+=c
    } else if (c===undefined||c===sep||c==='\n'||c==='\r') {
      fields.push(cell);cell='';ended=false
      if(fields.length>100) throw new Error(tooLarge)
      if(c!==sep) {
        if(c==='\r'&&value[i+1]==='\n') i++
        if(rows.length>=25001) throw new Error(tooLarge)
        rows.push(fields);fields=[]
      }
    } else if(ended) throw new Error(notTable)
    else if(c==='"'&&!cell) quoted=true
    else cell+=c
  }
  return rows
}

export function textGrid(text:string):Table|undefined {
  let rows:string[][]
  if (text.includes('\t')) rows=delimited(text,'\t')
  else if (/^\s*\|?.*\|.*\r?\n\s*\|?\s*:?-{3,}/.test(text)) {
    rows=text.trim().split(/\r?\n/).map(row=>row.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(s=>s.trim().replace(/\\\|/g,'|')))
    const line=rows.splice(1,1)[0]
    if(line.length!==rows[0].length||!line.every(s=>/^:?-{3,}:?$/.test(s))) throw new Error(notTable)
  } else if(text.includes(',')&&/[\r\n]/.test(text.trim())) rows=delimited(text,',')
  else return
  if (!rows.length||rows[0].length<2||rows.some(row=>row.length!==rows[0].length)) throw new Error(notTable)
  return {rows,header:Number(rows.length>1),review:true}
}

/** 仅生成副本表头，未选表头时不丢第一行。列名冲突逐个编号。 */
export function outputGrid(table:Table,depth:number):string[][] {
  const {rows}=table
  const width=rows[0]?.length
  if (!width||width>100||rows.length*width>500000||rows.length-depth>25000||
      rows.some(row=>row.some(cell=>cell.length>32767))) throw new Error(tooLarge)
  if (depth<0||depth>=rows.length||rows.some(row=>row.length!==width)) throw new Error(notTable)
  const taken=new Set<string>()
  const head=rows[0].map((_,i)=>{
    const title=rows.slice(0,depth).map(row=>row[i].trim()).filter(Boolean).join(' / ')||'列'+(i+1)
    let name=title
    for(let n=2;taken.has(name);n++) name=title+' ('+n+')'
    taken.add(name)
    return name
  })
  return [head,...rows.slice(depth)]
}

export function csv(rows:string[][]) {
  return rows.map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(',')).join('\r\n')
}
