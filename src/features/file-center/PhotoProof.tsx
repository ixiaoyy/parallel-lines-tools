import { useEffect, useRef, useState } from 'react'
import type { PhotoLink } from './fileVersions'
import './photo-proof.css'

/** 直接查看本版已交付的图片。进入对比才申请原图地址，切图或关闭时及时释放。 */
export default function PhotoProof({ photos, en }: {photos:PhotoLink[];en:boolean}) {
  const [index,setIndex]=useState(-1)
  const [raw,setRaw]=useState(false)
  const modal=useRef<HTMLDialogElement>(null)
  const image=useRef<HTMLImageElement>(null)
  const item=photos[index]
  const say=(zh:string,english:string)=>en?english:zh
  const change=(i:number)=>{setRaw(false);setIndex(i)}

  useEffect(()=>{
    const node=modal.current, preview=image.current
    if (!item || !node || !preview) return
    if (!node.open) node.showModal()
    const url=raw ? URL.createObjectURL(item.original) : item.url
    preview.src=url
    return ()=>{if(raw) URL.revokeObjectURL(url)}
  },[item,raw])

  return <>
    <div className="proof-strip">
      {photos.slice(0,3).map((photo,i)=><button key={i} type="button" className="proof-tile"
        onClick={()=>change(i)} aria-label={say('预览第 '+(i+1)+' 张','Preview image '+(i+1))}>
        <img src={photo.url} loading="lazy" decoding="async" alt=""/>
        {photos.length>1 && <span>{i+1}</span>}
      </button>)}
      {photos.length>3 && <button type="button" className="proof-tile" onClick={()=>change(3)}
        aria-label={say('查看更多图片','More images')}>+{photos.length-3}</button>}
    </div>
    {item && <dialog ref={modal} className="proof-view" aria-label={say('图片对照','Compare images')}
      onClose={()=>change(-1)} onClick={e=>{if(e.target===e.currentTarget) modal.current?.close()}}
      onKeyDown={e=>{
        if (e.key==='ArrowLeft' && index>0) change(index-1)
        if (e.key==='ArrowRight' && index+1<photos.length) change(index+1)
      }}>
      <div className="proof-bar">
        <div className="proof-title">
          <b>{raw?item.original.name:item.file.name}</b>
          <small>{raw?say('原图','Original'):item.width+' × '+item.height+' px'} · {((raw?item.original:item.file).size/1000).toLocaleString('en-US')} KB</small>
        </div>
        <button type="button" aria-pressed={raw} onClick={()=>setRaw(!raw)}>{raw?say('看成品','Result'):say('看原图','Original')}</button>
        <button type="button" className="proof-icon" aria-label={say('关闭预览','Close preview')} onClick={()=>modal.current?.close()}>×</button>
      </div>
      <div className="proof-stage" style={{aspectRatio:item.width+'/'+item.height}}><img ref={image} alt={raw?say('原图','Original'):say('成品','Result')}/></div>
      <div className="proof-bar">
        {photos.length>1 && <>
          <button type="button" className="proof-icon" aria-label={say('上一张','Previous')} disabled={!index} onClick={()=>change(index-1)}>‹</button>
          <span aria-live="polite">{index+1} / {photos.length}</span>
          <button type="button" className="proof-icon" aria-label={say('下一张','Next')} disabled={index+1>=photos.length} onClick={()=>change(index+1)}>›</button>
        </>}
        <a href={item.url} download={item.file.name} data-traffic-action="tool_download">{say('下载这张成品','Download result')}</a>
      </div>
    </dialog>}
  </>
}
