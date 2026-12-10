import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { PortraitMarks, PortraitSource } from './singlePortrait';

const keys=['right','left','mouth'] as const;
type Mark=typeof keys[number];

/** 透过原图的可拖动标点和键盘步进调位置，确认以前不影响舞台。 */
export default function PortraitLandmarks({source,zh,onApply,onDismiss}:{
  source:PortraitSource;zh:boolean;onApply(marks:PortraitMarks):Promise<void>;onDismiss():void;
}){
  const label=(cn:string,en:string)=>zh?cn:en;
  const names={right:label('画面左眼','Eye on the left'),left:label('画面右眼','Eye on the right'),mouth:label('嘴','Mouth')};
  const {width,height}=source.canvas;
  const [marks,setMarks]=useState<PortraitMarks>(()=>source.correction??source.landmarks??{
    right:{x:width*.37,y:height*.42},left:{x:width*.63,y:height*.42},mouth:{x:width*.5,y:height*.60}
  });
  const [selected,setSelected]=useState<Mark>('right');
  const [busy,setBusy]=useState(false);
  const [issue,setIssue]=useState<'marks'|'generation'|null>(null);
  const [previewUnavailable,setPreviewUnavailable]=useState(false);
  const dialog=useRef<HTMLDialogElement|null>(null);
  const preview=useRef<HTMLCanvasElement|null>(null);
  const dragging=useRef<Mark|null>(null);
  const canEdit=!busy&&!previewUnavailable;
  useLayoutEffect(()=>{
    // 只把像素复制到预览画布，不编码 PNG，也不改原图；SVG 标点仍按原图坐标定位。
    const ctx=preview.current?.getContext('2d');
    setPreviewUnavailable(!ctx);
    if(ctx){ctx.clearRect(0,0,width,height);ctx.drawImage(source.canvas,0,0);}
  },[source.canvas,width,height]);
  useEffect(()=>{dialog.current?.showModal();},[]);
  function update(mark:Mark,x:number,y:number){
    setIssue(null);
    setMarks(current=>({...current,[mark]:{x:Math.max(0,Math.min(width-1,x)),y:Math.max(0,Math.min(height-1,y))}}));
  }
  function place(event:PointerEvent<SVGSVGElement>,mark:Mark){
    const rect=event.currentTarget.getBoundingClientRect();
    update(mark,Math.round((event.clientX-rect.left)*width/rect.width),Math.round((event.clientY-rect.top)*height/rect.height));
  }
  async function apply(){
    if(!canEdit)return;
    setBusy(true);
    try{await onApply(marks);}
    catch(error){
      // 只有点位校验错误才提示重新标点；生成失败时保留当前角色。
      setIssue(error instanceof Error&&error.message==='marks'?'marks':'generation');
      setBusy(false);
    }
  }
  return <dialog className="av-layer-dialog av-landmark-dialog" ref={dialog} aria-label={label('手动微调五官','Adjust facial points')}
    onCancel={event=>{event.preventDefault();if(!busy)onDismiss();}}>
    <div className="av-layer-form">
      <header className="av-layer-head"><div><h2>{label('手动微调五官','Adjust facial points')}</h2>
        <p>{label('把三个标点放在双眼和嘴的中心。只处理当前这张图。','Place the three marks at the centers of the eyes and mouth. This only changes the current image.')}</p>
      </div><button className="av-layer-close" type="button" onClick={onDismiss} disabled={busy} aria-label={label('关闭','Close')}>×</button></header>
      <div className="av-layer-body">
        <div className="av-landmark-picks">{keys.map((key,index)=><button type="button" key={key} aria-pressed={key===selected}
          disabled={!canEdit} onClick={()=>setSelected(key)}>{index+1}. {names[key]}</button>)}</div>
        <div className="av-landmark-frame" style={{maxWidth:Math.ceil(width*Math.min(1,320/height,480/width))}}>
          <canvas ref={preview} width={width} height={height} aria-hidden="true" />
          <svg className="av-landmark-preview" width={width} height={height} viewBox={'0 0 '+width+' '+height} aria-label={label('五官标点图','Facial landmark preview')}
            onPointerDown={event=>{
              if(!canEdit)return;
              const mark=(event.target as SVGElement).getAttribute('data-mark') as Mark|null;
              dragging.current=mark??selected;setSelected(dragging.current);
              event.currentTarget.setPointerCapture(event.pointerId);place(event,dragging.current);
            }}
            onPointerMove={event=>{if(canEdit&&dragging.current)place(event,dragging.current);}}
            onLostPointerCapture={()=>{dragging.current=null;}}>
            {keys.map((key,index)=><g key={key} transform={'translate('+marks[key].x+' '+marks[key].y+') scale('+Math.max(width,height)/420+')'}>
              <circle data-mark={key} r="11" fill={key===selected?'#f4add8':'#2a2140'} stroke="#fff2ff" strokeWidth="2"/>
              <text textAnchor="middle" dominantBaseline="central" fill={key===selected?'#27162a':'white'} fontSize="11" pointerEvents="none">{index+1}</text>
            </g>)}
          </svg>
        </div>
        <div className="av-landmark-sliders">
          <label>{names[selected]} · X<input type="range" min={0} max={width-1} value={Math.round(marks[selected].x)} disabled={!canEdit} onChange={e=>update(selected,e.currentTarget.valueAsNumber,marks[selected].y)}/></label>
          <label>{names[selected]} · Y<input type="range" min={0} max={height-1} value={Math.round(marks[selected].y)} disabled={!canEdit} onChange={e=>update(selected,marks[selected].x,e.currentTarget.valueAsNumber)}/></label>
        </div>
      </div>
      <footer className="av-layer-footer"><div className="av-layer-feedback">
        {previewUnavailable?<p role="alert">{label('无法显示原图，请关闭弹窗后重试。','Could not show the picture. Close the dialog and try again.')}</p>:
          issue?<p role="alert">{issue==='marks'
          ?label('请检查左右眼顺序，以及嘴是否在双眼下方。','Check the eye order and place the mouth below the eyes.')
          :label('未能应用标点，当前角色未更改。请重试。','Could not apply the points. The current avatar is unchanged. Try again.')}</p>:
          <p>{source.landmarks?label('位置可靠时可保留转头。','Head poses remain when the landmarks are reliable.'):
            label('手动标点生成眨眼和张嘴，不推算转头。','Manual points enable blinks and mouth opening, not head turns.')}</p>}
      </div><div className="av-layer-buttons">
        <button type="button" disabled={busy} onClick={onDismiss}>{label('取消','Cancel')}</button>
        <button type="button" disabled={!canEdit} className="av-primary" onClick={()=>void apply()}>{label('应用标点','Apply points')}</button>
      </div></footer>
    </div>
  </dialog>;
}
