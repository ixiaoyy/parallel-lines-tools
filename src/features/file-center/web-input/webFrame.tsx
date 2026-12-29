import {createRoot} from 'react-dom/client'
import WebMaterialReview from './WebMaterialReview'
import type {Attachment} from '../webInput'

/** 复用文件执行页专用端口，不从地址参数读取材料。退出时卸载以停止当前操作。 */
export function mountWeb(port:MessagePort) {
  document.body.className='wm-root'
  const root=createRoot(document.body.appendChild(document.createElement('div')))
  let finished=false
  function done(items?:Attachment[]) {
    if(finished)return
    finished=true
    port.postMessage(items?{type:'materials',items}:'cancel')
    port.close()
    root.unmount()
  }
  port.onmessage=({data})=>{
    if (data?.type!=='review'||!Number.isInteger(data.slots)||data.slots<1||data.slots>20) return done()
    port.onmessage=()=>done()
    root.render(<WebMaterialReview input={data.input} slots={data.slots} goal={data.goal}
      add={done} close={()=>done()}/>)
  }
  port.postMessage('web-ready-v1')
}
