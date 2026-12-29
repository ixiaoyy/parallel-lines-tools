import { useState } from 'react'
import type { Delivery } from './workspaceReview'

/** 只分页展示实际结果；来源在本机关联，不进入下一次模型请求。 */
export default function ReviewList({delivery,english}:{delivery:Delivery;english:boolean}) {
  const [counts,more]=useState<Record<number,number>>({})
  return <div className="fc-delivery">
    {delivery.groups.map(({name,rows},i)=>{
      const limit=counts[i] ?? 5
      return <section key={i}>
        {(delivery.groups.length>1 || name!==delivery.text) && <strong>{name}</strong>}
        {!rows.length && <p>{english?'No matches':'没有匹配结果'}</p>}
        <ol>{rows.slice(0,limit).map(({title,url,origins},j)=><li key={j}>
          {url ? <a href={url} target="_blank" rel="noopener noreferrer">{title} ↗</a> : <span>{title}</span>}
          {!!origins.length && <details><summary>{english?'Source':'查看来源'}</summary>
            {origins.map((origin,k)=><p key={k}>{origin}</p>)}</details>}
        </li>)}</ol>
        {limit<rows.length && <button type="button" className="fc-preview" onClick={()=>more({...counts,[i]:limit+20})}>
          {english?'Show more':'显示更多'}（{limit}/{rows.length}）
        </button>}
      </section>
    })}
    {delivery.note && <p role="status">{delivery.note}</p>}
  </div>
}
