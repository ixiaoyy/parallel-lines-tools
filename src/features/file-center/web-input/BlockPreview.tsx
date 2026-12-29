import {useState} from 'react'
import type {Block,DocumentData} from './webDocument'
import {outputGrid,ambiguous,notTable} from './webTable'

export type Pick={block:Block;doc:DocumentData;depth:number;chosen:boolean}

/** 推荐只影响初始勾选；多张表不自动全选，正文不与同一表格重复入选。 */
export function suggestions(doc:DocumentData,goal:string):Pick[] {
  const kind=/表格|Excel|CSV|价格|报价|参数|核对|表头/i.test(goal)?'table':/列表|清单/.test(goal)?'list':
    /文章|正文|文字|摘要|总结|转成?\s*(?:PDF|Word)/i.test(goal)||doc.source?'text':doc.blocks[0]?.kind
  const wanted=doc.blocks.find(block=>block.kind===kind)??doc.blocks[0]
  return doc.blocks.map(block=>({doc,block,chosen:block===wanted,depth:block.table?.header??0}))
}

export function Preview({item,change}:{item:Pick;change:(depth:number)=>void}) {
  const {block,depth}=item
  const [page,setPage]=useState(0)
  const table=block.table
  if (!table) return <pre>{block.text}</pre>
  let grid:string[][]
  try {grid=outputGrid(table,depth)}
  catch(error) {return <p role="alert">{error instanceof Error?error.message:notTable}</p>}
  const offset=Math.min(page*30,Math.max(0,grid.length-2))
  return <>
    <div className="wm-row">
      <label>表头行数 <input type="number" min={0} max={table.rows.length-1} value={depth} onChange={e=>{
        const value=e.target.valueAsNumber
        if(Number.isInteger(value)&&value>=0&&value<table.rows.length) {change(value);setPage(0)}
      }}/></label>
      <span>{grid.length-1} 行数据 · {grid[0].length} 列</span>
      {grid.length>31&&<><button disabled={!offset} onClick={()=>setPage(page-1)}>上一页</button>
        <button disabled={offset+31>=grid.length} onClick={()=>setPage(page+1)}>下一页</button></>}
    </div>
    {table.review&&<p>{ambiguous}</p>}
    <div className="wm-scroll"><table><thead><tr><th>#</th>{grid[0].map((cell,i)=><th key={i}>{cell}</th>)}</tr></thead>
      <tbody>{grid.slice(offset+1,offset+31).map((row,i)=><tr key={offset+i}><th>{offset+i+1}</th>
        {row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
  </>
}
