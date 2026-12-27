import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { Alert, Box, Button, Paper, Slider, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import { validateImageDimensions } from '../compress/service';
import { composite, limitEdge, stroke, type RGB } from './mask';
import type { Request, Result } from './process.worker';

declare const __CUTOUT_MODEL_URL__: string;
type Mode = 'auto' | 'color';
type Brush = 'erase' | 'keep';
const checker: CSSProperties = {
  display:'block', width:'100%', height:'auto', borderRadius:4,
  backgroundImage:'conic-gradient(#80808040 25%,transparent 0 50%,#80808040 0 75%,transparent 0)',
  backgroundSize:'20px 20px'
};

/** 在本机单张编辑。选图、重新运行或取消后，旧结果与迟到消息都不能成为成品。 */
export default function RemoveBackground({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg = (cn:string,en:string) => zh?cn:en;
  const capable = !!__CUTOUT_MODEL_URL__ && typeof OffscreenCanvas !== 'undefined' && typeof WebAssembly !== 'undefined';
  const [mode,setMode] = useState<Mode>(capable?'auto':'color');
  const [original,setOriginal] = useState<ImageData>();
  const [sourceSize,setSourceSize] = useState('');
  const [name,setName] = useState('');
  const [color,setColor] = useState<RGB>([255,255,255]);
  const [tolerance,setTolerance] = useState(24);
  const [status,setStatus] = useState('');
  const [issue,setIssue] = useState('');
  const [review,setReview] = useState('');
  const [brush,setBrush] = useState<Brush>('erase');
  const [radius,setRadius] = useState(24);
  const [hasMask,setHasMask] = useState(false);
  const [accepted,setAccepted] = useState(false);
  const sourceCanvas=useRef<HTMLCanvasElement>(null);
  const resultCanvas=useRef<HTMLCanvasElement>(null);
  const worker=useRef<Worker>();
  const timer=useRef<number>();
  const generation=useRef(0);
  const editVersion=useRef(0);
  const picker=useRef<HTMLInputElement>(null);
  const mask=useRef<Uint8ClampedArray>();
  const initial=useRef<Uint8ClampedArray>();
  const rendered=useRef<ImageData>();
  const point=useRef<{x:number;y:number;id:number}>();
  const frame=useRef<number>();

  function stop() {
    generation.current++;
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current=undefined;
    window.cancelAnimationFrame(frame.current ?? 0);
    frame.current=undefined;
    point.current=undefined;
  }
  useEffect(()=>stop,[]);
  useEffect(()=>{
    if(!original)return;
    sourceCanvas.current?.getContext('2d')?.putImageData(original,0,0);
    draw();
  },[original,hasMask]);

  /** 输入只允许静态照片格式；读取文件头排除动画、超大或伪装文件，再降至工作画布。 */
  async function read(file:File) {
    stop();clearMask();setOriginal(undefined);setIssue('');setName(file.name);setSourceSize('');
    if(file.size<1 || file.size>20*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)){
      setStatus('');
      setIssue(msg('请选择不超过 20 MiB 的静态 JPEG、PNG 或 WebP。','Choose a static JPEG, PNG or WebP up to 20 MiB.'));
      return;
    }
    setStatus(msg('正在读取原图…','Opening the source image…'));
    const job=generation.current;
    timer.current=window.setTimeout(()=>{
      if(generation.current!==job)return;
      stop();setStatus('');setIssue(msg('读取超时，可重选文件。','Reading timed out. Choose a file again.'));
    },45000);
    try{
      await validateImageDimensions(file);
      if(generation.current!==job)return;
      const bmp=await createImageBitmap(file,{imageOrientation:'from-image'});
      try{
        if(generation.current!==job)return;
        const scale=Math.min(1,limitEdge/Math.max(bmp.width,bmp.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(bmp.width*scale));canvas.height=Math.max(1,Math.round(bmp.height*scale));
        const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
        ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
        const data=ctx.getImageData(0,0,canvas.width,canvas.height);
        canvas.width=canvas.height=0;
        setColor([data.data[0],data.data[1],data.data[2]]);
        setSourceSize(bmp.width+' × '+bmp.height);
        setOriginal(data);
      }finally{bmp.close();}
    }catch{
      if(generation.current===job)setIssue(msg('无法读取图片。可能损坏、过大或是动画。','Could not read the file: invalid, too large or animated.'));
    }finally{
      if(generation.current===job){window.clearTimeout(timer.current);setStatus('');}
    }
  }

  function clearMask() {
    editVersion.current++;
    mask.current=initial.current=undefined;rendered.current=undefined;point.current=undefined;
    setHasMask(false);setAccepted(false);setReview('');
  }

  /** 方式按钮只负责切换。再次点击当前方式不等于要求重跑，保留手工修过的轮廓。 */
  function changeMode(next:Mode) {
    if(next===mode)return;
    setMode(next);
    clearMask();
  }

  /** 显示输出像素但不改写原图数据，统一供画笔和 PNG 导出使用。 */
  function draw() {
    if(!original || !mask.current || !resultCanvas.current)return;
    const ctx=resultCanvas.current.getContext('2d');
    if(!ctx)return;
    const output=rendered.current ??=ctx.createImageData(original.width,original.height);
    composite(original.data,output.data,mask.current);
    ctx.putImageData(output,0,0);
  }

  function useMask(value:Uint8ClampedArray, warn:boolean) {
    editVersion.current++;
    initial.current=value.slice();mask.current=value;setHasMask(true);setAccepted(false);
    let left=0, removed=0;
    if(warn)for(const n of value){if(n>=220)left++;if(n<=35)removed++;}
    setReview(warn && (left<value.length*0.005 || removed<value.length*0.005)
      ? msg('软件几乎没有找到明确主体或背景，请核对轮廓，必要时用画笔修正。','Little foreground or background was found. Review the outline and refine it with the brush.')
      : msg('请对照发丝、边缘及透明区域；预览不是识别准确度保证。','Check hair, boundaries and transparency against the source.'));
    draw();
  }

  /** 同一时间只运行一次。取消或超时终止整个 Worker，不回退为云推理或另一个模型。 */
  function run() {
    if(!original || status || (mode==='auto'&&!capable))return;
    stop();clearMask();setIssue('');
    setStatus(mode==='auto'?msg('正在准备模型…','Preparing model…'):msg('正在清除边缘连通背景…','Removing edge-connected background…'));
    try{
      const active=new Worker(new URL('./process.worker.ts',import.meta.url),{type:'module'});
      worker.current=active;
      const fail=(text:string)=>{
        if(worker.current!==active)return;
        stop();setStatus('');setIssue(text);
      };
      timer.current=window.setTimeout(()=>fail(msg('超过 2 分钟，任务已停止。可用纯色清除或手动擦除。','Stopped after 2 minutes. Try color removal or the manual brush.')),120000);
      active.onmessage=({data}:MessageEvent<Result>)=>{
        if(worker.current!==active)return;
        if(data.type==='progress'){
          setStatus(data.stage==='model'?msg('正在从本站加载模型…','Loading the model from this site…'):msg('正在本机识别主体…','Detecting the subject locally…'));
        }else if(data.type==='failure')fail(data.issue==='unavailable'
          ?msg('本站模型无法读取，可改用纯色清除或画笔。','The local model is unavailable. Try color removal or the brush.')
          :msg('处理失败。可用较小图片，或用画笔手动处理。','Processing failed. Try a smaller image or the manual brush.'));
        else{stop();setStatus('');useMask(data.mask,true);}
      };
      active.onerror=active.onmessageerror=()=>fail(msg('未能运行本机 Worker。','Could not start the local worker.'));
      const source=original.data.slice();
      active.postMessage({source,width:original.width,height:original.height,mode,color,tolerance} satisfies Request,[source.buffer]);
    }catch{stop();setStatus('');setIssue(msg('设备暂不支持这项处理。','This device could not run the operation.'));}
  }

  function coordinates(event:MouseEvent<HTMLCanvasElement>) {
    const rect=event.currentTarget.getBoundingClientRect();
    return {
      x:Math.min(event.currentTarget.width-1,Math.max(0,Math.floor((event.clientX-rect.x)*event.currentTarget.width/rect.width))),
      y:Math.min(event.currentTarget.height-1,Math.max(0,Math.floor((event.clientY-rect.y)*event.currentTarget.height/rect.height)))
    };
  }

  function paint(event:PointerEvent<HTMLCanvasElement>, start=false) {
    if(!original||!mask.current||status)return;
    const {x,y}=coordinates(event);
    if(start){event.currentTarget.setPointerCapture(event.pointerId);point.current={x,y,id:event.pointerId};}
    const previous=point.current;
    if(!previous||previous.id!==event.pointerId)return;
    stroke(mask.current,original.width,original.height,previous.x,previous.y,x,y,radius,brush==='keep'?255:0);
    point.current={x,y,id:event.pointerId};
    editVersion.current++;
    setAccepted(false);
    if(frame.current===undefined) frame.current=window.requestAnimationFrame(()=>{frame.current=undefined;draw();});
  }

  function save() {
    if(!accepted||!hasMask||status||!resultCanvas.current)return;
    const job=generation.current;
    const version=editVersion.current;
    draw();
    resultCanvas.current.toBlob(blob=>{
      if(job!==generation.current || version!==editVersion.current)return;
      if(!blob){setIssue(msg('PNG 编码失败。','PNG encoding failed.'));return;}
      const href=URL.createObjectURL(blob);
      window.setTimeout(()=>URL.revokeObjectURL(href),30000);
      const link=document.createElement('a');link.href=href;
      link.download=(name.replace(/\.[^.]*$/,'')||'cutout')+'-cutout.png';link.click();
    },'image/png');
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2}>
      <Paper variant="outlined" sx={{p:{xs:1.5,sm:2.5}}}>
        <Stack spacing={1.5}>
          <Typography variant="h6" component="h2">{msg('选择图片与清除方式','Choose an image and removal method')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('原图不离开浏览器。支持静态 JPEG、PNG、WebP，单张 20 MiB；成品长边最多 2048 像素。自动识别首次需从本站加载约 42 MiB 权重及运行资源。',
                 'The image stays in your browser. JPEG, PNG or WebP up to 20 MiB; output is limited to 2048 px on its longest side. First AI use loads about 42 MiB of weights plus runtime files from this site.')}
          </Typography>
          <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={picker} onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(file)void read(file);
          }} />
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <Button variant="outlined" onClick={()=>picker.current?.click()}>{msg('选择图片','Choose image')}</Button>
            {name && <Typography sx={{overflowWrap:'anywhere',minWidth:0}}>{name}</Typography>}
            {!!status && <Button onClick={()=>{stop();setStatus('');setIssue(msg('本次处理已取消。','Cancelled.'));}}>{msg('取消','Cancel')}</Button>}
          </Stack>
          {original && <Typography variant="body2">{msg('原始尺寸：','Source: ')}{sourceSize} · {msg('成品画布：','Output canvas: ')}{original.width} × {original.height}</Typography>}
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button size="small" variant={mode==='auto'?'contained':'outlined'} disabled={!capable||!!status} onClick={()=>changeMode('auto')}>{msg('自动识别主体','Detect subject')}</Button>
            <Button size="small" variant={mode==='color'?'contained':'outlined'} disabled={!!status} onClick={()=>changeMode('color')}>{msg('清除纯色背景','Remove solid background')}</Button>
          </Stack>
          {!capable && <Alert severity="info">{msg('此版本或设备未启用自动模型。纯色清除和手动画笔仍可用。','The automatic model is not enabled in this build or device. Color removal and manual editing still work.')}</Alert>}
          {original && mode==='color' && <Stack>
            <Typography variant="body2">{msg('点击原图选背景色。只删除与图像边缘连通的相近色。容差：','Pick a color on the source. Only similar regions connected to an edge are removed. Tolerance: ')}{tolerance}</Typography>
            <Box role="img" aria-label={msg('已选背景色','Selected background color')} sx={{width:28,height:18,border:1,bgcolor:'rgb('+color.join(',')+')'}}/>
            <Slider aria-label={msg('颜色容差','Color tolerance')} min={0} max={100} value={tolerance} disabled={!!status}
              onChange={(_,n)=>{if(typeof n==='number'&&n!==tolerance){setTolerance(n);clearMask();}}}/>
          </Stack>}
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="contained" disabled={!original||!!status} onClick={run}>{msg('开始清除背景','Remove background')}</Button>
            <Button disabled={!original||!!status} onClick={()=>original&&useMask(new Uint8ClampedArray(original.width*original.height).fill(255),false)}>{msg('直接用画笔','Start with a manual brush')}</Button>
          </Stack>
          {status && <Typography role="status">{status}</Typography>}
          {issue && <Alert severity="warning">{issue}</Alert>}
        </Stack>
      </Paper>
      {__CUTOUT_MODEL_URL__ && !import.meta.env.DEV && <Typography variant="caption">
        <a href="/assets/cutout-NOTICE.txt" target="_blank" rel="noopener noreferrer">{msg('模型来源与许可','Model source and licenses')}</a>
      </Typography>}
      {original && <Paper variant="outlined" sx={{p:{xs:1.5,sm:2.5}}}>
        <Stack spacing={1.5}>
          <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))'},gap:1.5}}>
            <Box>
              <Typography>{msg('原图','Original')}</Typography>
              <canvas ref={sourceCanvas} width={original.width} height={original.height} aria-label={msg('原图，纯色模式可点选背景','Original image, click to sample in color mode')}
                style={{...checker,cursor:mode==='color'?'crosshair':'default'}}
                onClick={e=>{
                  // 触屏滚动也会触发按下；只有完成点击且取到不同颜色才使原结果失效。
                  if(mode!=='color'||status)return;
                  const {x,y}=coordinates(e);
                  const at=(y*original.width+x)*4;
                  if(color.every((channel,i)=>channel===original.data[at+i]))return;
                  setColor([original.data[at],original.data[at+1],original.data[at+2]]);
                  clearMask();
                }}/>
            </Box>
            {hasMask && <Box>
              <Typography>{msg('成品预览','Result preview')}</Typography>
              <canvas ref={resultCanvas} width={original.width} height={original.height} aria-label={msg('透明成品与画笔编辑区','Transparent preview and brush canvas')}
                style={{...checker,touchAction:'none',cursor:'crosshair'}}
                onPointerDown={(e:PointerEvent<HTMLCanvasElement>)=>paint(e,true)}
                onPointerMove={(e:PointerEvent<HTMLCanvasElement>)=>paint(e)}
                onPointerUp={()=>{point.current=undefined;}} onPointerCancel={()=>{point.current=undefined;}}/>
            </Box>}
          </Box>
          {hasMask && <>
            <Alert severity="info">{review}</Alert>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button variant={brush==='erase'?'contained':'outlined'} onClick={()=>setBrush('erase')}>{msg('擦除画笔','Erase brush')}</Button>
              <Button variant={brush==='keep'?'contained':'outlined'} onClick={()=>setBrush('keep')}>{msg('保留画笔','Restore brush')}</Button>
              <Button onClick={()=>{if(initial.current){editVersion.current++;mask.current=initial.current.slice();setAccepted(false);draw();}}}>{msg('还原初始轮廓','Reset to initial mask')}</Button>
            </Stack>
            <Typography variant="body2">{msg('画笔半径','Brush radius')}：{radius} px</Typography>
            <Slider aria-label={msg('画笔半径','Brush radius')} min={3} max={90} value={radius}
              onChange={(_,n)=>{if(typeof n==='number')setRadius(n);}}/>
            <Button variant="outlined" onClick={()=>setAccepted(true)} disabled={accepted}>{accepted?msg('已确认当前轮廓','Current mask confirmed'):msg('确认当前轮廓','Confirm current mask')}</Button>
            <Button variant="contained" disabled={!accepted} onClick={save}>{msg('下载透明 PNG','Download transparent PNG')}</Button>
          </>}
        </Stack>
      </Paper>}
    </Stack>
  );
}
