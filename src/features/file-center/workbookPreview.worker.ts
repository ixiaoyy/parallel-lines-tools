import { read, SSF, utils } from 'xlsx'
import type { SheetData } from '../../pages/tools/office/excel-merge/service'

/** 只接收本次生成的快照，不重读原件，不执行公式。普通数值不按 Excel 的显示宽度舍入。 */
self.onmessage = async ({data:file}: MessageEvent<File>) => {
  try {
    const book = read(await file.arrayBuffer(), {dense:true, cellFormula:false, cellNF:true, cellHTML:false})
    const sheets: {name:string;sheet:SheetData}[] = []
    for (const name of book.SheetNames) {
      const tab = book.Sheets[name]
      const data = tab['!data']!
      const {r,c} = utils.decode_range(tab['!ref']!).e
      const headers = Array.from({length:c+1}, (_,j) => String(data[0][j].v))
      const rows: SheetData['rows'] = []
      for (let i=1; i<=r; i++) {
        rows.push(headers.map((_,j) => {
          const cell = data[i]?.[j]
          if (cell?.v == null) return null
          const value = cell.v as string|number|boolean
          return typeof cell.z === 'string' && SSF.is_date(cell.z) ? {value,dateFormat:cell.z} : {value}
        }))
      }
      // 来源表前半是位置索引，后半是取舍记录。分开分页，避免手机上每条普通记录都挤出五个空字段。
      if (name === '来源' && headers[0] === '结果行号' && headers[1] === '原始位置') {
        const notes = rows.filter(row => !row[0])
        if (notes.length) sheets.push({name:'处理记录',sheet:{headers:headers.slice(1),rows:notes.map(row => row.slice(1))}})
        sheets.push({name,sheet:{headers:headers.slice(0,2), rows:rows.filter(row => row[0]).map(row => row.slice(0,2))}})
      } else sheets.push({name,sheet:{headers,rows}})
    }
    self.postMessage(sheets)
  } catch {
    self.postMessage(null)
  }
}
