import {useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import WebMaterialReview from './WebMaterialReview'
import type {ComponentProps} from 'react'

/** 工具箱顶层只持有本机核对窗口，不替用户提交任务。 */
export default function WebMaterialDialog(props:ComponentProps<typeof WebMaterialReview>) {
  const box=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const element=box.current!
    element.showModal()
    return ()=>element.close()
  },[])
  return createPortal(<dialog className="wm-dialog" aria-label="添加网页材料" ref={box}
    onCancel={props.close} onKeyDown={event=>event.stopPropagation()} onDrop={event=>{event.stopPropagation();event.preventDefault()}}>
    <WebMaterialReview {...props}/>
  </dialog>,document.body)
}
