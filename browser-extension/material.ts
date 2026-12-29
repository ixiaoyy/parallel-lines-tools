import type {Mode,Snapshot} from './capture.js'

export const names:Record<Mode,string>={selection:'选区',article:'正文',table:'表格',list:'列表'}
export const notices={
  missing:'请先在平行线工作台或文件处理中心开启网页接收。',
  blocked:'当前页面不支持读取，请换一个网页试试。',
  empty:'没有找到可读取的正文，可以选中文字后再添加。',
  long:'网页内容较多，请选择需要处理的部分。',
  expired:'原来的任务已关闭或发生变化，请重新选择接收任务。',
  unknown:'尚未确认材料是否添加成功，请先查看当前任务。'
}
export type Failure=keyof typeof notices
export type Material={name:string;content:string;captured:number;host:string;kind:Mode}
export type Target={session:string;destination:'工作台'|'文件处理中心';until:number}
export type Preview={material:Material;grid?:string[][]}|Failure

/** 统一表头只补空缺、重名列，不归并两列或修改单元格数值。 */
function headers(input:string[]) {
  const used=new Set<string>()
  return input.map((title,i)=>{
    const base=title.trim()||'列'+(i+1)
    let label=base
    for(let n=2;used.has(label);n++) label=base+' ('+n+')'
    used.add(label)
    return label
  })
}

/** 返回与实际投递完全一致的预览。遇到超长或空材料禁止发送，网址只按主动勾选加入。 */
export function materialFor(page:Snapshot,header:boolean,cite:boolean,id:string):Preview {
  if (page.overflow) return 'long'
  const structured=page.mode==='table'||page.mode==='list'
  const title=(page.title||page.host).replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,72)
  const name=(title||page.host)+' · '+names[page.mode]+(structured?' '+(page.index+1):'')+' · '+id.slice(0,6)+(structured?'.csv':'.txt')
  let content=page.text
  let grid:string[][]|undefined
  if (structured) {
    const first=page.mode==='table'&&header
    const rows=page.rows.slice(first?1:0)
    if (!rows.some(row=>row.some(cell=>cell.trim()))) return 'empty'
    const keys=page.mode==='list'?['序号','内容']:first?page.rows[0]:page.rows[0].map((_,i)=>'列'+(i+1))
    grid=[headers(cite?[...keys,'来源网址']:keys),...rows.map(row=>cite?[...row,page.link]:row)]
    if (grid[0].length>100) return 'long'
    // 表格只进入文件中心的文本 CSV 解析器，RFC 4180 引号转义；不生成电子表格公式。
    const lines:string[]=[]
    let bytes=0
    for (const row of grid) {
      const line=row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(',')
      bytes+=line.length
      if(bytes>20000) return 'long'
      lines.push(line)
    }
    content=lines.join('\r\n')
  } else {
    if (!content.trim()) return 'empty'
    if (cite) content+='\n\n来源：'+page.link
  }
  if (content.length>20000) return 'long'
  return {material:{name,content,captured:page.captured,host:page.host,kind:page.mode},grid}
}

/** 仅接受弹窗生成的材料字段；不允许指定路径、操作、外部地址或任意文件类型。 */
export function validMaterial(value:unknown):value is Material {
  if (!value||typeof value!=='object'||Object.keys(value).length!==5) return false
  const {name,content,host,captured,kind}=value as Material
  return typeof kind==='string'&&Object.hasOwn(names,kind)&&Number.isSafeInteger(captured)&&captured>0&&
    typeof name==='string'&&name.length<=150&&!/[\\/\x00-\x1f]/.test(name)&&
    name.endsWith(kind==='table'||kind==='list'?'.csv':'.txt')&&
    typeof host==='string'&&/^[a-z0-9.:[\]_-]{1,260}$/i.test(host)&&
    typeof content==='string'&&!!content.trim()&&content.length<=20000
}
