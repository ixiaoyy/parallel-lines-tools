import { limits, previewValue, type SheetData } from '../../pages/tools/office/excel-merge/service'

export type Projection = { columns:string[]; link:string }
type Section = {name:string;sheet:SheetData}
const invalid=()=>new Error('invalid_file_action')

/** 工作台只读取已交付记录。只取链接时不读取其他标题列，不能指定任意工作表。 */
export function projection(raw:unknown):Projection {
  if (!raw || typeof raw!=='object' || !('columns' in raw) || !('link' in raw) ||
      !Array.isArray(raw.columns) || raw.columns.length>limits.columns || typeof raw.link!=='string') throw invalid()
  const columns:string[]=[...raw.columns]
  if (!columns.every(name=>typeof name==='string' && name.trim() && name.length<=160) ||
      new Set(columns).size!==columns.length || raw.link.length>160 || columns.includes(raw.link)) throw invalid()
  return {columns,link:raw.link}
}

export type ResultItem={title:string;url:string;origins:string[]}

/** 原材料记录和成品复核共用同一投影。顺序及重复行原样保留，空项不静默跳过。 */
export function projectItems(table:SheetData,locations:string[][],select:Projection):ResultItem[] {
  const {headers,rows}=table
  if (!headers.length || headers.length>limits.columns || new Set(headers).size!==headers.length ||
      rows.length>limits.rows || rows.length*headers.length>limits.cells) throw invalid()
  const names=select.columns.length || select.link ? select.columns : headers
  const columns=names.map(name=>headers.indexOf(name))
  const link=select.link ? headers.indexOf(select.link) : -1
  if (columns.includes(-1) || select.link && link<0) throw new Error('missing_column')
  return rows.map((row,i)=>{
    const url=link<0 ? '' : previewValue(row[link])
    const values=columns.map((index,j)=>{
      const value=previewValue(row[index])
      return columns.length===1 ? value : names[j]+'：'+value
    })
    // 空标题不能整行消失，尤其不能导致后续待办错位。
    const title=values.join(' · ').trim() || url
    if (!title || !locations[i].length) throw invalid()
    return {title,url,origins:locations[i]}
  })
}

/** 对已导出的同一份工作簿做列投影。只把成品行号与原件位置交回本机，不取冲突取舍或已移出行。 */
export function resultItems(sections:Section[],select:Projection) {
  const table=sections[0]
  if (table?.name!=='结果') throw invalid()
  const {rows}=table.sheet
  const sources=sections.find(section=>section.name==='来源')?.sheet
  const locations=rows.map(()=>[] as string[])
  if (sources) {
    for (const [line,source] of sources.rows) {
      const n=line?.value
      if (typeof n!=='number' || !Number.isInteger(n) || !locations[n-2] || typeof source?.value!=='string') throw invalid()
      locations[n-2].push(source.value)
    }
  }
  return projectItems(table.sheet,locations,select)
}
