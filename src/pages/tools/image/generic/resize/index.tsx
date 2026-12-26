import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, LinearProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import { preset, valid } from './dimensions';
import { archive, resizeImages } from './service';
import { bounds, formats, resizeModes, ResizeError, type Entry, type Issue, type Mode, type Options } from './types';

type Ready = Extract<Entry,{output:File}>;

/** 每项预览只持有自己的 Blob 地址。换批、改选项或卸载时立即释放。 */
function Preview({ file, label }: { file: File; label: string }) {
  const [url,setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  },[file]);
  return url ? <Box component="img" src={url} alt={label} loading="lazy" sx={{
    width:'100%',height:122,objectFit:'contain',
    bgcolor:'background.default',
    backgroundImage:'conic-gradient(#80808032 25%,transparent 0 50%,#80808032 0 75%,transparent 0)',
    backgroundSize:'16px 16px',borderRadius:1 }} /> : null;
}

function sizeText(file: File) {
  return file.size < 1024 ? file.size + ' B' : (file.size / 1024).toFixed(1) + ' KiB';
}

/** 保留原缩放入口，编辑不算成品；每次只执行一份确认的文件和尺寸设置。 */
export default function ResizeImage({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg = (cn: string,en: string) => zh ? cn : en;
  const [settings] = useState(() => preset(window.location.hash));
  const [options,setOptions] = useState(settings.options);
  const [files,setFiles] = useState<File[]>([]);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [done,setDone] = useState(0);
  const [running,setRunning] = useState(false);
  const [error,setError] = useState('');
  const [preview,setPreview] = useState(-1);
  const [zipping,setZipping] = useState(false);
  const active = useRef<AbortController>();
  const timer = useRef<number>();
  const picker = useRef<HTMLInputElement>(null);
  const modes = [msg('指定宽度','Set width'),msg('指定高度','Set height'),msg('适应尺寸框','Fit within a box'),
    msg('精确宽高（拉伸）','Exact size (stretch)'),msg('按百分比','Percentage')];
  const labels: Record<Issue,string> = {
    count:msg('单批最多 20 张。','Choose up to 20 files.'),
    batchBytes:msg('本批合计超过 100 MiB。','This batch exceeds 100 MiB.'),
    size:msg('文件为空或超限（SVG 2 MiB，其他 20 MiB）。','Empty or oversized file (SVG: 2 MiB, other files: 20 MiB).'),
    type:msg('不支持此文件类型。','Unsupported file type.'),
    invalid:msg('文件损坏或尺寸无法读取。','Invalid image or unreadable dimensions.'),
    pixels:msg('源图或目标过大，请减小尺寸或拆分动画。','Source or target too large. Reduce dimensions or split animation.'),
    animation:msg('此时仅 GIF 支持动画缩放。','Only GIF animation can be resized here.'),
    vector:msg('SVG 含脚本、链接、样式表或其他不支持的引用。请先保存为独立静态矢量图。','SVG contains unsupported content or references. Save a standalone static vector first.'),
    format:msg('浏览器无法按原格式或帧数输出。','Could not preserve the format or frame count.'),
    failed:msg('本机编码失败，未生成该文件。','Local encoding failed.'),
    outputLimit:msg('已达本批 120 MiB 成品上限。','Batch output limit of 120 MiB reached.')
  };
  const succeeds = entries.filter((entry): entry is Ready => 'output' in entry);
  const picked = entries[preview];

  function stop() {
    active.current?.abort();
    active.current = undefined;
    window.clearTimeout(timer.current);
  }
  useEffect(() => stop,[]);

  function reset(message = '') {
    stop();setEntries([]);setDone(0);setRunning(false);setZipping(false);setPreview(-1);setError(message);
  }

  function update(next: Partial<Options>) {
    reset();setOptions(prev=>({...prev,...next}));
  }

  function add(incoming: File[]) {
    if (!incoming.length) return;
    const next = [...files,...incoming];
    if(next.length>bounds.files) return reset(labels.count);
    if(next.reduce((sum,file)=>sum+file.size,0)>bounds.batchBytes) return reset(labels.batchBytes);
    reset();setFiles(next);
  }

  /** 先取文件和参数快照，迟到的 Worker 或编码回调不能恢复已取消的成品。 */
  async function run() {
    if(active.current||!files.length||!valid(options))return;
    reset();
    const request=new AbortController();
    active.current=request;
    setRunning(true);
    timer.current=window.setTimeout(()=>reset(msg('已等待 2 分钟，任务停止。请减少本批文件或目标像素。','Stopped after 2 minutes. Try fewer files or smaller targets.')),120000);
    try {
      const result=await resizeImages(files,options,request.signal,n=>{if(active.current===request)setDone(n);});
      if(active.current!==request)return;
      setEntries(result);
      setPreview(result.findIndex(item=>'output' in item));
    } catch (cause) {
      if(active.current===request) setError(labels[cause instanceof ResizeError?cause.issue:'failed']);
    } finally {
      if(active.current===request) {stop();setRunning(false);}
    }
  }

  function download(file: Blob, name: string) {
    const url=URL.createObjectURL(file);
    window.setTimeout(()=>URL.revokeObjectURL(url),30000);
    const a=document.createElement('a'); a.href=url; a.download=name; a.click();
  }

  async function zip() {
    if(active.current||!succeeds.length)return;
    const request=new AbortController();active.current=request;
    setZipping(true);setError('');
    timer.current=window.setTimeout(()=>{
      stop();setZipping(false);setError(msg('打包超时；仍可逐张下载。','Packing timed out. Individual downloads are available.'));
    },120000);
    try {
      const result=await archive(entries,request.signal);
      if(active.current===request) download(result,'resized-images.zip');
    } catch {
      if(active.current===request) setError(msg('打包失败；仍可逐张下载。','Could not pack the ZIP. Individual downloads are available.'));
    } finally {
      if(active.current===request){ stop();setZipping(false); }
    }
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2.25}>
      <Typography color="text.secondary">{msg('文件在当前浏览器处理。保留原件，成品另存。','Files stay in this browser. Results are separate copies.')}</Typography>
      {settings.state !== 'none' && <Alert severity={settings.state==='ready'?'info':'warning'}>
        {settings.state==='ready'?msg('已带入工作台尺寸，选图后先核对。','Desk settings applied. Review them after selecting files.'):
          msg('工作台尺寸参数无效，请手动核对。','Invalid Desk settings. Check the dimensions manually.')}
      </Alert>}
      <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'1fr 1fr'},gap:2}}>
        <Paper variant="outlined" sx={{p:2,minWidth:0}} onDragOver={event=>event.preventDefault()}
          onDrop={event=>{event.preventDefault();add(Array.from(event.dataTransfer.files));}}>
          <Stack spacing={1.5}>
            <Typography component="h2" variant="h6">{msg('选择原图','Source images')}</Typography>
            <Typography variant="body2" color="text.secondary">
              {msg('拖入或选择 JPEG、PNG、WebP、GIF、独立静态 SVG。最多 20 张，单张 20 MiB、合计 100 MiB（SVG 单张 2 MiB）。',
                'Drop or choose JPEG, PNG, WebP, GIF or standalone static SVG. Up to 20 files, 20 MiB each and 100 MiB total (2 MiB per SVG).')}
            </Typography>
            <input hidden type="file" multiple accept={formats.join(',')} ref={picker} onChange={event=>{
              add(Array.from(event.target.files??[]));event.target.value='';
            }} />
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button variant="outlined" onClick={()=>picker.current?.click()}>{files.length?msg('添加图片','Add images'):msg('选择图片','Choose images')}</Button>
              {!!files.length && <Button onClick={()=>{reset();setFiles([]);}}>{msg('清空','Clear')}</Button>}
            </Stack>
            {files.map((file,i)=><Stack key={i} direction="row" alignItems="center" gap={1}>
              <Typography variant="body2" sx={{flex:1,minWidth:0,overflowWrap:'anywhere'}}>{file.name} · {sizeText(file)}</Typography>
              <Button size="small" aria-label={msg('移除 ','Remove ')+(i+1)}
                onClick={()=>{reset();setFiles(files.filter((_,j)=>j!==i));}}>{msg('移除','Remove')}</Button>
            </Stack>)}
          </Stack>
        </Paper>
        <Paper variant="outlined" sx={{p:2,minWidth:0}}>
          <Stack spacing={1.5}>
            <Typography component="h2" variant="h6">{msg('核对目标尺寸','Review target dimensions')}</Typography>
            <TextField select size="small" label={msg('缩放方式','Resize method')} value={options.mode}
              SelectProps={{native:true}} onChange={event=>{
                const mode=event.target.value as Mode;
                update(mode==='exact'?{mode,upscale:true}:{mode});
              }}>
              {resizeModes.map((mode,i)=><option key={mode} value={mode}>{modes[i]}</option>)}
            </TextField>
            {options.mode!=='height'&&options.mode!=='percent'&&<TextField size="small" label={msg('宽度（像素）','Width (px)')}
              value={options.width} onChange={event=>update({width:event.target.value})} inputProps={{inputMode:'numeric'}} />}
            {options.mode!=='width'&&options.mode!=='percent'&&<TextField size="small" label={msg('高度（像素）','Height (px)')}
              value={options.height} onChange={event=>update({height:event.target.value})} inputProps={{inputMode:'numeric'}} />}
            {options.mode==='percent'&&<TextField size="small" label={msg('比例（%）','Scale (%)')}
              value={options.percent} onChange={event=>update({percent:event.target.value})} inputProps={{inputMode:'numeric'}} />}
            {options.mode!=='exact' ? <FormControlLabel label={msg('允许放大','Allow upscaling')} control={
              <Checkbox checked={options.upscale} onChange={(_,value)=>update({upscale:value})} />} /> :
              <Alert severity="info">{msg('精确宽高会拉伸原图，不保持比例。','Exact width and height stretch the image.')}</Alert>}
            {options.mode==='fit'&&<Typography variant="body2">{msg('等比放入目标框内，不裁剪、不补边。','Fit proportionally without cropping or padding.')}</Typography>}
            <Typography variant="body2" color="text.secondary">
              {msg('宽高限 1–16384 像素，源图或成品单张最多 2400 万像素；GIF 的画布像素乘帧数最多 1 亿。比例为 1–1000% 的整数。',
                'Dimensions: 1–16,384 px, up to 24 million pixels per image. GIF canvas pixels times frames: up to 100 million. Integer scale: 1–1000%.')}
            </Typography>
            {!valid(options)&&<Alert severity="warning">{msg('请填写范围内的整数。','Enter integers in the allowed range.')}</Alert>}
            {running?<Stack spacing={1}>
              <LinearProgress variant="determinate" value={done/files.length*100} />
              <Typography role="status">{msg('已处理 ','Processed ')}{done}/{files.length}</Typography>
              <Button onClick={()=>reset(msg('已取消，本批没有交付结果。','Cancelled. No results delivered.'))}>{msg('取消缩放','Cancel')}</Button>
            </Stack>:<Button variant="contained" disabled={!files.length||!valid(options)||zipping} onClick={()=>void run()}>
              {msg('开始缩放','Resize images')}
            </Button>}
          </Stack>
        </Paper>
      </Box>
      {error&&<Alert severity="warning">{error}</Alert>}
      {!!entries.length&&<Paper variant="outlined" sx={{p:2,minWidth:0}}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('缩放结果','Resize results')} · {succeeds.length}/{entries.length}</Typography>
          {succeeds.length!==entries.length&&<Alert severity="warning">{msg('未成功的文件不会进入压缩包，原因见每项。','Failed files are excluded from the ZIP. Reasons are listed below.')}</Alert>}
          {entries.map((item,i)=><Stack key={i} direction="row" gap={1} alignItems="center" flexWrap="wrap">
            <Typography sx={{flex:'1 1 160px',minWidth:0,overflowWrap:'anywhere'}}>{item.input.name}</Typography>
            {'issue' in item ? <Typography color="error.main" variant="body2">{labels[item.issue]}</Typography> : <>
              <Typography variant="body2">{item.before.join(' × ')} → {item.after.join(' × ')} · {sizeText(item.output)}</Typography>
              <Button size="small" onClick={()=>setPreview(i)}>{msg('对照','Compare')}</Button>
              <Button size="small" onClick={()=>download(item.output,item.output.name)}>{msg('下载','Download')}</Button>
            </>}
          </Stack>)}
          {picked&&'output' in picked&&<Box sx={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:1.5}}>
            <Box><Typography variant="body2">{msg('原图','Original')} · {sizeText(picked.input)}</Typography><Preview file={picked.input} label={msg('原图预览','Original image')} /></Box>
            <Box><Typography variant="body2">{msg('成品','Result')} · {sizeText(picked.output)}</Typography><Preview file={picked.output} label={msg('成品预览','Resized image')} /></Box>
          </Box>}
          {succeeds.length>1&&<Button variant="contained" disabled={zipping||running} onClick={()=>void zip()}>
            {zipping?msg('正在打包…','Packing…'):msg('下载成功项 ZIP','Download successful files as ZIP')}
          </Button>}
        </Stack>
      </Paper>}
    </Stack>
  );
}
