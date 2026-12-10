import { lazy, Suspense, useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Helmet } from 'react-helmet';
import { IkiMotion, IkiPlayer } from '@ikijs/engine';
import { StandardParameter as P, type IkiModel, type IkiParameter } from '@ikijs/format';
import { importIki, importParts, namedLayerRoles, normalizeLook, presets, readLayerPngs, SINGLE_PORTRAIT_TOOL, templateModel, warmLook, warmTemplate, type LayerPng, type Look } from './model';
import type { ChatMood } from './AvatarChat';
import LayerImport, { layerPngMessage } from './LayerImport';
import './studio.css';

const AvatarChat=lazy(()=>import('./AvatarChat'));
type PortraitAction='blink'|'mouth'|'nod';
const portraitHeadParameters=new Set<string>([P.AngleX,P.AngleY,P.AngleZ]);

const KEY = 'pingx.avatar-studio.v1';
type Pair = readonly [string, string];
const labels: Record<string, Pair> = {
  [P.AngleX]:['转头','Turn'],[P.AngleY]:['抬头','Nod'],[P.AngleZ]:['歪头','Tilt'],
  [P.EyeOpenLeft]:['左眼开合','Left eye'],[P.EyeOpenRight]:['右眼开合','Right eye'],
  [P.EyeSmileLeft]:['左眼笑意','Left eye smile'],[P.EyeSmileRight]:['右眼笑意','Right eye smile'],
  [P.EyeballX]:['视线左右','Gaze horizontal'],[P.EyeballY]:['视线上下','Gaze vertical'],
  [P.BrowLeftY]:['左眉高低','Left brow height'],[P.BrowRightY]:['右眉高低','Right brow height'],
  [P.BrowLeftAngle]:['左眉角度','Left brow angle'],[P.BrowRightAngle]:['右眉角度','Right brow angle'],
  [P.MouthOpen]:['嘴巴开合','Mouth open'],[P.MouthForm]:['嘴角弧度','Mouth shape'],[P.Cheek]:['腮红','Blush'],
  [P.BodyAngleX]:['身体转向','Body turn'],[P.BodyAngleY]:['身体前倾','Body lean'],[P.BodyAngleZ]:['身体侧倾','Body tilt'],
  [P.Breath]:['呼吸幅度','Breath'],[P.AmbientSway]:['发丝摆动','Hair sway']
};
const groups: { name: Pair; ids: readonly string[] }[] = [
  {name:['头部角度','Head angle'], ids:[P.AngleX,P.AngleY,P.AngleZ]},
  {name:['眼睛与眉毛','Eyes and brows'], ids:[P.EyeOpenLeft,P.EyeOpenRight,P.EyeballX,P.EyeballY,P.EyeSmileLeft,P.EyeSmileRight,P.BrowLeftY,P.BrowRightY,P.BrowLeftAngle,P.BrowRightAngle]},
  {name:['嘴型与表情','Mouth and expression'], ids:[P.MouthOpen,P.MouthForm,P.Cheek]},
  {name:['身体与物理','Body and physics'], ids:[P.BodyAngleX,P.BodyAngleY,P.BodyAngleZ,P.Breath,P.AmbientSway]}
];
const alreadyGrouped = new Set(groups.flatMap(g => g.ids));
const springOutputs = new Set<string>([P.HairSwayX,P.HairSwayZ,P.HairBackSway]);
const lookSliders = [
  {id:'skin', name:['肤色明暗','Skin tone']},
  {id:'hairLength', name:['后发长度','Hair length']},
  {id:'eyeWidth', name:['眼形宽度','Eye width']},
  {id:'faceWidth', name:['脸型宽度','Face width']},
  {id:'collarWidth', name:['肩领宽度','Shoulder width']}
] as const;
const colors = [{id:'hair', name:['发色','Hair']},{id:'eyes',name:['瞳色','Eyes']},{id:'outfit',name:['衣服','Clothes']},{id:'accent',name:['配饰','Accents']}] as const;
const expressions: {name: Pair; values: Record<string,number>}[] = [
  {name:['自然','Neutral'],values:{}},
  {name:['微笑','Smile'],values:{[P.MouthForm]:.85,[P.MouthOpen]:.28,[P.Cheek]:.45,[P.EyeOpenLeft]:.72,[P.EyeOpenRight]:.72}},
  {name:['惊讶','Surprise'],values:{[P.MouthOpen]:.9,[P.BrowLeftY]:.7,[P.BrowRightY]:.7}},
  {name:['眨眼','Wink'],values:{[P.EyeOpenRight]:0,[P.MouthForm]:.35}},
  {name:['害羞','Shy'],values:{[P.Cheek]:.9,[P.AngleY]:-8,[P.EyeballX]:.35,[P.MouthForm]:.55}}
];

type Saved = { look: Look; values: Record<string,number>; imported: boolean; warm: boolean };
function saved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && raw.version === 1) {
      const values = Object.fromEntries(Object.entries((raw.values && typeof raw.values === 'object') ? raw.values : {}).slice(0,100)
        .filter((entry): entry is [string,number] => /^Param[A-Za-z0-9_]+$/.test(entry[0]) && typeof entry[1] === 'number' && Number.isFinite(entry[1])));
      return {look:normalizeLook(raw.look),values,imported:raw.imported === true,warm:raw.warm === true};
    }
  } catch { /* storage may be unavailable */ }
  return {look:warmLook,values:{},imported:false,warm:true};
}
function saveFile(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const link=document.createElement('a'); link.href=url; link.download=name;
  link.click(); window.setTimeout(() => URL.revokeObjectURL(url),5000);
}
async function modelStore(mode: 'read'|'write'|'clear', model?: IkiModel) {
  const opening = indexedDB.open('pingx-avatar-studio', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('drafts');
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    opening.onsuccess=() => resolve(opening.result); opening.onerror=() => reject(opening.error);
  });
  try {
    return await new Promise<IkiModel|undefined>((resolve,reject) => {
      const tx=db.transaction('drafts',mode==='read'?'readonly':'readwrite');
      const store=tx.objectStore('drafts');
      const request=mode==='read'?store.get('avatar'):mode==='write'?store.put(model,'avatar'):store.delete('avatar');
      tx.oncomplete=()=>resolve(mode==='read'?request.result:undefined);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

function Range({name,value,min,max,step,onChange}: {name:string; value:number; min:number; max:number; step:number; onChange(value:number):void}) {
  const valueId=useId();
  return <label className="av-slider" htmlFor={valueId}><span>{name}<output>{Number(value.toFixed(2))}</output></span>
    <input id={valueId} type="range" min={min} max={max} step={step} value={value} onChange={event=>onChange(event.currentTarget.valueAsNumber)}/></label>;
}

export default function AvatarStudio() {
  const { i18n } = useTranslation();
  const zh=(i18n.resolvedLanguage??i18n.language).startsWith('zh');
  const l=(pair:Pair)=>pair[zh?0:1];
  const t=(cn:string,en:string)=>zh?cn:en;
  const [initial] = useState(saved);
  const [look,setLook]=useState(initial.look);
  const [warm,setWarm]=useState(initial.warm);
  const [chat,setChat]=useState(false);
  const [model,setModel]=useState<IkiModel|null>(null);
  const [external,setExternal]=useState<IkiModel|null>(null);
  const [restoring,setRestoring]=useState(initial.imported);
  const [pose,setPose]=useState(initial.values);
  const [tab,setTab]=useState<'pose'|'look'>('pose');
  const [idle,setIdle]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches && Object.keys(initial.values).length===0);
  const [tracking,setTracking]=useState(false);
  const [status,setStatus]=useState<Pair|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [importing,setImporting]=useState(false);
  const [layersToAssign,setLayersToAssign]=useState<LayerPng[]|null>(null);
  const [pngIssue,setPngIssue]=useState<string|null>(null);
  const [portraitIssue,setPortraitIssue]=useState<Pair|null>(null);
  const [portraitBusy,setPortraitBusy]=useState(false);
  const [canvasEpoch,setCanvasEpoch]=useState(0);
  const can=useRef<HTMLCanvasElement|null>(null);
  const player=useRef<IkiPlayer|null>(null);
  const live=useRef({idle,tracking,pose});
  live.current={idle,tracking,pose};
  const gaze=useRef<{x:number;y:number}|null>(null);
  const capture=useRef(false);
  const portraitRequest=useRef<AbortController|null>(null);
  const portraitActions=useRef<Partial<Record<PortraitAction,{model:IkiModel; start:number}>>>({});

  useEffect(()=>()=>portraitRequest.current?.abort(),[]);

  useEffect(()=>{
    if(!initial.imported)return;
    let dead=false;
    modelStore('read').then(m=>{if(!dead&&m)setExternal(m);}).catch(()=>{}).finally(()=>{if(!dead)setRestoring(false);});
    return ()=>{dead=true;};
  },[initial.imported]);

  useEffect(()=>{
    if(restoring)return;
    if(external){setModel(external);return;}
    let cancelled=false;
    const timer=window.setTimeout(()=>{
      setLoading(true);setError(null);
      (warm?warmTemplate(look):templateModel(look)).then(m=>{if(!cancelled)setModel(m);}).catch((e:unknown)=>{
        if(!cancelled){setError(e instanceof Error?e.message:String(e));setLoading(false);}
      });
    },110);
    return()=>{cancelled=true;window.clearTimeout(timer);};
  },[look,warm,external,restoring]);

  useEffect(()=>{
    const canvas=can.current;
    if(!model||!canvas)return;
    let instance:IkiPlayer;
    try{ instance=player.current??new IkiPlayer(canvas); player.current=instance; }
    catch{setError('WebGL2');setLoading(false);return;}
    let raf=0, gone=false;
    let visible=!document.hidden;
    const motion=new IkiMotion(model,id=>instance.getParameter(id),(id,value)=>instance.setParameter(id,value));
    const valid=new Map(model.parameters.map(p=>[p.id,p]));
    let manual=false;
    function tick(time:number){
      if(gone||!visible||!canvas)return;
      const {idle:animate,pose:values,tracking:follow}=live.current;
      if(animate) {motion.update(time);manual=false;}
      else {
        // 单图始终先回到静止参数；动作被滑杆打断时不会残留在闭眼或张嘴帧。
        if(!manual||model?.generator?.tool===SINGLE_PORTRAIT_TOOL){model!.parameters.forEach(p=>instance.setParameter(p.id,p.default));manual=true;}
        for(const [id,value] of Object.entries(values)) if(valid.has(id))instance.setParameter(id,value);
      }
      if(follow&&gaze.current){ instance.setParameter(P.EyeballX,gaze.current.x*.68);instance.setParameter(P.EyeballY,gaze.current.y*.55); }
      // 短动作各自覆盖预览帧；点头只暂调俯仰，不改转头、歪头或保存值。
      for(const kind of ['blink','mouth','nod'] as const){
        const demo=portraitActions.current[kind];
        if(demo?.model!==model)continue;
        const elapsed=time-demo.start;
        const duration=kind==='blink'?440:760;
        if(kind==='nod'){
          const param=valid.get(P.AngleY);
          if(param){
            const base=values[param.id]??param.default;
            const aim=base>param.min?param.min:param.max;
            const progress=Math.max(0,Math.min(1,elapsed/duration));
            const amount=(1-Math.cos(progress*2*Math.PI))/2;
            instance.setParameter(param.id,base+(aim-base)*amount);
          }
        }else{
          const amount=Math.max(0,Math.min(1,elapsed/85,(duration-elapsed)/130));
          const ids=kind==='blink'?[P.EyeOpenLeft,P.EyeOpenRight]:[P.MouthOpen];
          for(const id of ids){
            const base=values[id]??valid.get(id)?.default??0;
            instance.setParameter(id,base+((kind==='blink'?0:1)-base)*amount);
          }
        }
        if(elapsed>=duration)delete portraitActions.current[kind];
      }
      if(capture.current) {
        capture.current=false;
        canvas.toBlob(blob=>{if(blob)saveFile(blob,'pingx-avatar.png');else setStatus(['截图失败，请重试','Snapshot failed. Try again.']);},'image/png');
      }
      raf=requestAnimationFrame(tick);
    }
    function visibility(){visible=!document.hidden;if(!visible){cancelAnimationFrame(raf);instance.stop();}else if(!gone){instance.start();raf=requestAnimationFrame(tick);}}
    setLoading(true);setError(null);
    instance.load(model).then(result=>{
      if(gone||result.superseded)return;
      if(result.failedTextures.length)throw new Error('Texture load failed');
      document.addEventListener('visibilitychange',visibility);
      if(visible){instance.start();raf=requestAnimationFrame(tick);}
      setLoading(false);
    }).catch((err:unknown)=>{if(!gone){setError(err instanceof Error?err.message:String(err));setLoading(false);}});
    return()=>{gone=true;cancelAnimationFrame(raf);instance.cancelLoad();instance.stop();document.removeEventListener('visibilitychange',visibility);};
  },[model,canvasEpoch]);
  useEffect(()=>()=>{player.current?.destroy();player.current=null;},[]);
  useEffect(()=>{
    const canvas=can.current;
    if(!canvas)return;
    const onLost=(event:Event)=>{event.preventDefault();setError('WebGL2');};
    const onRestored=()=>{player.current?.destroy();player.current=null;setError(null);setCanvasEpoch(n=>n+1);};
    canvas.addEventListener('webglcontextlost',onLost);canvas.addEventListener('webglcontextrestored',onRestored);
    return()=>{canvas.removeEventListener('webglcontextlost',onLost);canvas.removeEventListener('webglcontextrestored',onRestored);};
  },[]);

  /** 成功绑定或读取后才替换当前预览；取消或失败保留正在编辑的角色。 */
  function openImported(next:IkiModel){
    portraitActions.current={};
    setError(null);setChat(false);setExternal(next);setPose({});setIdle(next.generator?.tool!==SINGLE_PORTRAIT_TOOL);setTab('pose');
    setStatus(['导入成功。文件未上传。','Imported locally. No files were uploaded.']);
  }
  /** 单图入口：选图即在本机分析，失败或取消时保留原来的角色。 */
  async function loadSinglePortrait(file?:File){
    if(!file||portraitRequest.current||importing)return;
    const request=new AbortController();
    portraitRequest.current=request;
    setPortraitBusy(true);setPortraitIssue(null);
    try {
      const {makeSinglePortrait}=await import('./singlePortrait');
      const portrait=await makeSinglePortrait(file,request.signal);
      if(request.signal.aborted)return;
      setTracking(false);
      openImported(portrait);
      setStatus(portrait.parameters.some(param=>param.id===P.AngleX)
        ? ['角色已生成。可调转头和歪头，也可预览点头、眨眼或张嘴。','Avatar ready. Adjust turn or tilt, or preview a nod, blink or mouth opening.']
        : ['角色已生成。当前图片暂不支持转头、点头或歪头，可以预览眨眼和张嘴。','Avatar ready. Head poses are unavailable for this image, but it can blink and open its mouth.']);
    } catch(error) {
      if(request.signal.aborted)return;
      const issue=error instanceof Error?error.message:'';
      const messages:Record<string,Pair>={
        file:['请选择 PNG、JPG 或 WebP 图片。','Choose a PNG, JPG or WebP image.'],
        size:['请换一张 12 MB 以内、短边至少 160 像素、总像素不超过 3200 万的图片。','Choose an image up to 12 MB, at least 160 pixels on the shorter edge and no more than 32 megapixels.'],
        decode:['打不开这张图片，请换一张 PNG、JPG 或 WebP。','Could not open this image. Try a PNG, JPG or WebP.'],
        face:['没有找到一张清楚的正脸。请换一张只有一位角色、脸部清晰的立绘。','Could not find one clear face. Try a front-facing illustration with one character.'],
        eyes:['没有找准两只眼睛。请换一张正脸、双眼无遮挡的立绘。','Could not locate both eyes. Try a front-facing illustration with both eyes visible.'],
        mouth:['没有找准嘴的位置。请换一张嘴部无遮挡、轮廓清楚的立绘。','Could not locate the mouth. Try an illustration with a clear, unobstructed mouth.'],
        timeout:['识别超过 30 秒。请关掉占用较大的页面后重试。','Detection took over 30 seconds. Close other demanding tabs and try again.'],
        runtime:['本地识别暂不可用。请刷新重试；如果还不行，可换用新版 Edge 或 Chrome。','Refresh and try again. If it still fails, try a recent Edge or Chrome.']
      };
      setPortraitIssue(messages[issue]??messages.runtime);
    } finally {
      if(portraitRequest.current===request){
        portraitRequest.current=null;
        if(!request.signal.aborted)setPortraitBusy(false);
      }
    }
  }
  async function loadFiles(files: File[], mode: 'png'|'iki'){
    if(!files.length||portraitRequest.current)return;
    setImporting(true);setStatus(null);setPngIssue(null);
    try{
      if(mode==='iki'){
        openImported(await importIki(files[0]));
        return;
      }
      const layers=await readLayerPngs(files);
      const roles=namedLayerRoles(layers);
      // 保留标准命名的一键导入；普通文件名或未配齐的部位先交给用户确认。
      if(roles)openImported(await importParts(layers,roles));
      else setLayersToAssign(layers);
    }catch(e){
      if(mode==='png')setPngIssue(layerPngMessage(e,zh));
      else setStatus(['未导入：'+(e instanceof Error?e.message:String(e)),'Import failed: '+(e instanceof Error?e.message:String(e))]);
    }finally{setImporting(false);}
  }
  function updateParam(p:IkiParameter,value:number){
    // 转头和歪头滑杆不打断短动作；手动调眼睛或嘴时仍结束短动作。
    if(!portraitHeadParameters.has(p.id))portraitActions.current={};
    setIdle(false);setPose(values=>({...values,[p.id]:value}));player.current?.setParameter(p.id,value);
  }
  function changeExpression(values:Record<string,number>){
    portraitActions.current={};setTracking(false);setIdle(false);setPose(values);
    model?.parameters.forEach(p=>player.current?.setParameter(p.id,values[p.id]??p.default));
  }
  async function storeDraft(){
    try{
      if(external)await modelStore('write',external);
      localStorage.setItem(KEY,JSON.stringify({version:1,look,values:pose,imported:!!external,warm}));
      if(!external)await modelStore('clear').catch(()=>{});
      setStatus(['已保存到当前浏览器','Saved in this browser']);
    }catch{setStatus(['本机保存失败，可导出 .iki 文件','Local save failed. Export an .iki file instead.']);}
  }
  function exportModel(){
    if(!model)return;
    const result={...model,parameters:model.parameters.map(p=>({...p,default:pose[p.id]??p.default}))};
    saveFile(new Blob([JSON.stringify(result)],{type:'application/json'}),'pingx-avatar.iki');
  }
  function pointer(event:PointerEvent<HTMLCanvasElement>){
    if(!tracking)return;
    const r=event.currentTarget.getBoundingClientRect();
    gaze.current={x:Math.max(-1,Math.min(1,((event.clientX-r.left)/r.width)*2-1)),y:Math.max(-1,Math.min(1,1-((event.clientY-r.top)/r.height)*2))};
  }
  const byId=new Map(model?.parameters.map(p=>[p.id,p]));
  const advanced=model?.parameters.filter(p=>!alreadyGrouped.has(p.id)&&!springOutputs.has(p.id))??[];
  const slider=(parameter:IkiParameter)=><Range key={parameter.id} name={labels[parameter.id]?l(labels[parameter.id]):parameter.name??parameter.id} value={pose[parameter.id]??parameter.default} min={parameter.min} max={parameter.max} step={parameter.max-parameter.min>6?.5:.01} onChange={value=>updateParam(parameter,value)}/>;
  const selectPreset=(id:Look['preset'])=>{setChat(false);setExternal(null);setWarm(false);setLook(normalizeLook({preset:id}));setPose({});};
  const selectWarm=()=>{setExternal(null);setWarm(true);setLook(warmLook);setPose({});};
  const ready=!!model&&!loading&&!error;
  const singlePortrait=model?.generator?.tool===SINGLE_PORTRAIT_TOOL;
  const portraitTurn=singlePortrait?byId.get(P.AngleX):undefined;
  const portraitTilt=singlePortrait?byId.get(P.AngleZ):undefined;
  const portraitCanNod=singlePortrait&&byId.has(P.AngleY);
  const inPortraitPreview=(id:string)=>singlePortrait&&portraitHeadParameters.has(id);
  function previewPortrait(kind:PortraitAction){
    if(!ready||!model||(kind==='nod'&&!portraitCanNod))return;
    setTracking(false);setIdle(false);
    portraitActions.current[kind]={model,start:performance.now()};
  }
  const chatMood=(mood:ChatMood)=>{
    if(!ready)return;
    if(mood==='thoughtful')changeExpression({[P.AngleX]:-5,[P.AngleY]:-5,[P.EyeOpenLeft]:.84,[P.EyeOpenRight]:.84});
    else if(mood==='smile')changeExpression({[P.EyeOpenLeft]:.94,[P.EyeOpenRight]:.94,[P.MouthOpen]:.49});
    else if(mood==='surprised')changeExpression({[P.AngleY]:5,[P.BrowLeftY]:.45,[P.BrowRightY]:.45,[P.MouthOpen]:.65});
    else changeExpression({});
  };

  return <main className="av-studio" aria-label={t('数字人工作室','Avatar Studio')}>
    <Helmet><title>{t('数字人工作室 | 平行线工具箱','Avatar Studio | PingX Toolbox')}</title><meta name="description" content={t('浏览器本地制作、调整和导出可动二维角色。','Create, pose and export a live 2D avatar in your browser.')}/></Helmet>
    <header className="av-intro"><div><div className="av-kicker"><span/> PINGX TOOLBOX / AVATAR LAB</div><h1>{t('数字人工作室','Avatar Studio')}</h1><p>{t('一张可动的立绘，调到你喜欢的样子。','Pose, style and save a character of your own.')}</p></div><span className="av-private">◈ {t('本机处理 · 无需登录','On-device · No sign-in')}</span></header>
    <section className="av-single-entry" aria-label={t('单图生成角色','Create from one image')}>
      <div>
        <h2>{t('一张立绘，生成可动角色','Make a character from one picture')}</h2>
        <p>{t('选一张单人正脸立绘，眼睛和嘴清晰可见。图片只在本机处理。','Pick a front-facing illustration with one character and visible eyes and mouth. The image stays on this device.')}</p>
        {portraitBusy&&<p role="status">{t('正在识别眼睛和嘴…','Finding the eyes and mouth…')}</p>}
        {portraitIssue&&<p role="alert">{l(portraitIssue)}</p>}
      </div>
      <label className="av-file av-single-pick" aria-disabled={portraitBusy||importing}>
        {t('选择一张立绘','Choose one picture')}
        <input type="file" aria-label={t('选择一张立绘','Choose one picture')} accept=".png,.jpg,.jpeg,.webp" disabled={portraitBusy||importing}
          onChange={event=>{void loadSinglePortrait(event.currentTarget.files?.[0]);event.currentTarget.value='';}}/>
      </label>
    </section>
    <div className={'av-layout'+(chat?' av-chat-active':'')}>
      <aside className="av-left" aria-label={t('模板与表情','Presets and expressions')}>
        <section><h2>{t('形象模板','Character presets')}</h2><button type="button" className={'av-preset'+(!external&&warm?' active':'')} aria-pressed={!external&&warm} disabled={portraitBusy} onClick={selectWarm}><i style={{background:'#9f6245',borderColor:'#efb04f'}}/>{t('小暖','Xiaonuan')}</button>{presets.map(p=><button key={p.id} type="button" className={'av-preset'+(!external&&!warm&&look.preset===p.id?' active':'')} aria-pressed={!external&&!warm&&look.preset===p.id} disabled={portraitBusy} onClick={()=>selectPreset(p.id)}><i style={{background:p.hair,borderColor:p.accent}}/>{zh?p.zh:p.en}</button>)}</section>
        {!singlePortrait&&<section><h2>{t('快速表情','Expressions')}</h2>{expressions.map(e=><button key={e.name[1]} type="button" className="av-expression" disabled={!ready} onClick={()=>changeExpression(e.values)}>{l(e.name)}</button>)}</section>}
        <section className="av-import"><h2>{t('导入自己的素材','Import your art')}</h2>
          <label className="av-file">{t('导入分层图片','Import layered images')}<input type="file" aria-label={t('导入分层 PNG','Import layered PNGs')} accept=".png,image/png" multiple disabled={importing||portraitBusy} onChange={event=>{void loadFiles(Array.from(event.currentTarget.files??[]),'png');event.currentTarget.value='';}}/></label>
          <small>{t('脸、左眼、右眼和嘴各一张。请从同尺寸画布导出透明 PNG，保留每个部位的位置，不用改文件名。','Start with a face, left eye, right eye and mouth. Export transparent PNGs on the same canvas, with each part in place. No renaming needed.')}</small>
          {pngIssue&&<p className="av-import-error" role="alert">{pngIssue}</p>}
          <label className="av-file">{t('打开 .iki 模型','Open .iki model')}<input type="file" aria-label={t('打开 .iki 模型','Open .iki model')} accept=".iki,.json" disabled={importing||portraitBusy} onChange={event=>{void loadFiles(Array.from(event.currentTarget.files??[]),'iki');event.currentTarget.value='';}}/></label>
        </section>
      </aside>
      <section className="av-center" aria-label={t('实时预览','Live preview')}>
        <div className="av-stage" data-testid="avatar-stage"><div className="av-stage-label"><span/> {ready?'LIVE / IKI':'AVATAR PREVIEW'}</div>
          <canvas ref={can} className="av-canvas" width={576} height={672} onPointerMove={pointer} onPointerLeave={()=>{gaze.current=null; if(tracking){player.current?.setParameter(P.EyeballX,pose[P.EyeballX]??0);player.current?.setParameter(P.EyeballY,pose[P.EyeballY]??0);}}} aria-label={t('数字人预览画布','Avatar preview canvas')}/>
          {loading&&<div className="av-stage-status" role="status">{t('正在装配角色…','Preparing character…')}</div>}
          {error&&<div className="av-stage-status" role="alert">{error==='WebGL2'?t('当前浏览器无法启动 WebGL2。可试试新版 Edge 或 Chrome。','WebGL2 is unavailable. Try a recent Edge or Chrome.'):t('角色未能加载：','Could not load the avatar: ')+error}</div>}
        </div>
        {ready&&(portraitTurn||portraitTilt)&&<div className="av-single-turn">
          {portraitTurn&&slider(portraitTurn)}
          {portraitTilt&&slider(portraitTilt)}
        </div>}
        <div className="av-stage-actions">
          {warm&&!external&&<button type="button" className={chat?'':'av-primary'} disabled={!ready} aria-pressed={chat} onClick={()=>{setChat(!chat);if(chat)changeExpression({});}}>{chat?t('回到编辑','Back to editing'):t('和小暖聊聊','Chat with Xiaonuan')}</button>}
          {singlePortrait?<>
            {portraitCanNod&&<button type="button" disabled={!ready} onClick={()=>previewPortrait('nod')}>{t('预览点头','Preview nod')}</button>}
            <button type="button" disabled={!ready} onClick={()=>previewPortrait('blink')}>{t('预览眨眼','Preview blink')}</button>
            <button type="button" disabled={!ready} onClick={()=>previewPortrait('mouth')}>{t('预览张嘴','Preview mouth opening')}</button>
          </>:<>
            <label><input type="checkbox" checked={idle} onChange={e=>setIdle(e.currentTarget.checked)}/>{t('待机动作','Idle motion')}</label>
            <label><input type="checkbox" checked={tracking} onChange={e=>setTracking(e.currentTarget.checked)}/>{t('视线跟随','Follow pointer')}</label>
          </>}
          <button type="button" disabled={!ready} onClick={()=>changeExpression({})}>{t('重置姿势','Reset pose')}</button>
        </div>
        <div className="av-save"><button className="av-primary" type="button" disabled={!ready} onClick={()=>void storeDraft()}>{t('保存到本机','Save locally')}</button><button type="button" disabled={!ready} onClick={()=>{capture.current=true;}}>{t('记录效果 · PNG','Capture PNG')}</button><button type="button" disabled={!ready} onClick={exportModel}>{t('导出 .iki','Export .iki')}</button></div>
        <p role="status" className="av-message">{status?l(status):importing?t('正在读取本机素材…','Reading local files…'):t('保存只在此浏览器。导出 .iki 可以带到另一台设备。','Your draft stays in this browser. Export an .iki file to move it.')}</p>
      </section>
      <aside className="av-right" aria-label={t('参数面板','Parameter panel')}>
        {chat?<Suspense fallback={<p role="status">{t('正在打开聊天…','Opening chat…')}</p>}><AvatarChat zh={zh} onMood={chatMood}/></Suspense>:<><div className="av-panel-head"><h2>{t('参数控制','Parameters')}</h2><span>{model?.parameters.filter(p=>!springOutputs.has(p.id)&&!inPortraitPreview(p.id)).length??'–'} {t('项','knobs')}</span></div>
        <div className="av-tabs"><button type="button" aria-pressed={tab==='pose'} onClick={()=>setTab('pose')}>{t('动作','Pose')}</button><button type="button" aria-pressed={tab==='look'} onClick={()=>setTab('look')}>{t('形象','Appearance')}</button></div>
        <div className="av-controls">
          {tab==='look' ? external?<p>{t('自带素材的外形由原图决定，可在「动作」里调节姿态。','Imported artwork keeps its own look. Adjust its motion in Pose.')}</p>:warm?<section><h3>{t('原画配色','Illustration colors')}</h3><div className="av-colors">{colors.slice(0,2).map(c=><label key={c.id}>{t(c.id==='hair'?'头发色调':'瞳孔色调',c.id==='hair'?'Hair tint':'Iris tint')}<input type="color" value={look.palette[c.id]} onChange={e=>{const color=e.currentTarget.value;setLook(v=>({...v,palette:{...v.palette,[c.id]:color}}));}}/></label>)}</div><Range name={t('面部亮度','Face brightness')} min={-30} max={0} step={1} value={look.skin} onChange={skin=>setLook(v=>({...v,skin}))}/><p>{t('保留原画线条与笔触；可切换其他预设调整脸型和发长。','Keeps the original artwork; switch presets for face shape and hair length.')}</p></section>:<>
            <section><h3>{t('配色','Palette')}</h3><div className="av-colors">{colors.map(c=><label key={c.id}>{l(c.name)}<input aria-label={l(c.name)} type="color" value={look.palette[c.id]} onChange={e=>{const color=e.currentTarget.value;setLook(v=>({...v,palette:{...v.palette,[c.id]:color}}));}}/></label>)}</div></section>
            <section><h3>{t('轮廓尺寸','Shape')}</h3>{lookSliders.map(s=><Range key={s.id} name={l(s.name)} min={-30} max={30} step={1} value={look[s.id]} onChange={value=>setLook(v=>({...v,[s.id]:value}))}/>)}<label className="av-accessory"><input type="checkbox" checked={look.accessory} onChange={e=>{const accessory=e.currentTarget.checked;setLook(v=>({...v,accessory}));}}/>{t('星形配饰','Star accessories')}</label></section></>:<>
           {groups.map(g=>{const list=g.ids.flatMap(id=>inPortraitPreview(id)?[]:byId.get(id)??[]);return list.length?<section key={g.name[1]}><h3>{l(g.name)}</h3>{list.map(slider)}</section>:null;})}
           {advanced.length>0&&<section><h3>{t('更多参数','More parameters')}</h3>{advanced.map(slider)}</section>}
          </>}
        </div></>}
      </aside>
    </div>
    {layersToAssign&&<LayerImport files={layersToAssign} zh={zh}
      onCreate={async (layers, roles)=>openImported(await importParts(layers,roles))}
      onDismiss={()=>setLayersToAssign(null)}/>}
  </main>;
}
