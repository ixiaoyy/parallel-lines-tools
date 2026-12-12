import { lazy, Suspense, useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Helmet } from 'react-helmet';
import { IkiMotion, IkiPlayer } from '@ikijs/engine';
import { StandardParameter as P, physicsInputs, type IkiExpressionParameter, type IkiModel, type IkiParameter } from '@ikijs/format';
import { importIki, importParts, namedLayerRoles, normalizeLook, presets, readLayerPngs, SINGLE_PORTRAIT_TOOL, templateModel, warmLook, warmTemplate, type LayerPng, type Look } from './model';
import type { ChatMood } from './AvatarChat';
import LayerImport, { layerPngMessage } from './LayerImport';
import { createStageMesh } from './stageMesh';
import type { StageBackground, StageFormat } from './stageMedia';
import type { PortraitMarks, PortraitSource } from './singlePortrait';
import PortraitLandmarks from './PortraitLandmarks';
import './studio.css';
import { prepareRig } from './dialogue/performance';

// 对话复用当前角色和舞台，不增加路由；音轨及检测器仅进入该模式后按需读取。
const DialoguePanel=lazy(()=>import('./dialogue/DialoguePanel'));

// 聊天接口只由 Vite 开发服务提供，正式构建不展示入口，也不加载聊天面板。
const AvatarChat=import.meta.env.DEV?lazy(()=>import('./AvatarChat')):null;
type PortraitAction='blink'|'mouth'|'nod';
type StageAction='nod'|'tilt'|'greet'|'breeze';
const shortActions:{id:StageAction;name:Pair;params:readonly string[]}[]=[
  {id:'nod',name:['点头','Nod'],params:[P.AngleY]},
  {id:'tilt',name:['歪头','Tilt'],params:[P.AngleZ]},
  {id:'greet',name:['打招呼','Greet'],params:[P.AngleZ,P.BodyAngleY,P.MouthOpen]},
  {id:'breeze',name:['微风','Breeze'],params:[P.AmbientSway]}
];
const stageBackgrounds:{id:StageBackground;name:Pair}[]=[
  {id:'studio',name:['暗色星空','Night sky']},
  {id:'clear',name:['透明棋盘格','Transparency grid']},
  {id:'green',name:['绿幕','Green screen']}
];
const portraitHeadParameters=new Set<string>([P.AngleX,P.AngleY,P.AngleZ]);

/** 按点头开始后的毫秒数计算一段动作的进度；两端停稳，区间外保持 0 或 1。 */
function nodRamp(ms:number,start:number,end:number){
  const t=Math.max(0,Math.min(1,(ms-start)/(end-start)));
  return t*t*(3-2*t);
}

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
type QuickExpression = {id: string; name: Pair; values: Record<string,number>};
const expressions: QuickExpression[] = [
  {id:'neutral',name:['自然','Neutral'],values:{}},
  {id:'smile',name:['微笑','Smile'],values:{[P.MouthForm]:.85,[P.MouthOpen]:.28,[P.Cheek]:.45,[P.EyeOpenLeft]:.72,[P.EyeOpenRight]:.72}},
  {id:'surprise',name:['惊讶','Surprise'],values:{[P.MouthOpen]:.9,[P.BrowLeftY]:.7,[P.BrowRightY]:.7}},
  {id:'wink',name:['眨眼','Wink'],values:{[P.EyeOpenRight]:0,[P.MouthForm]:.35}},
  {id:'shy',name:['害羞','Shy'],values:{[P.Cheek]:.9,[P.AngleY]:-8,[P.EyeballX]:.35,[P.MouthForm]:.55}}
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
  const builtInWarm=useRef<IkiModel|null>(null);
  const [dialogueModel,setDialogueModel]=useState<IkiModel|null>(null);
  const dialogue=!!model&&model===dialogueModel&&model===builtInWarm.current;
  const dialogueFrame=useRef<(()=>Record<string,number>)|null>(null);
  const [external,setExternal]=useState<IkiModel|null>(null);
  const [restoring,setRestoring]=useState(initial.imported);
  const [pose,setPose]=useState(initial.values);
  const [quickExpression,setQuickExpression]=useState<string|null>(null);
  const [tab,setTab]=useState<'pose'|'look'>('pose');
  const [idle,setIdle]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches && Object.keys(initial.values).length===0);
  const [tracking,setTracking]=useState(false);
  const [steer,setSteer]=useState(false);
  const [background,setBackground]=useState<StageBackground>('studio');
  const backgroundId=useId();
  const toolsPanel=useRef<HTMLDetailsElement>(null);
  const toolsTrigger=useRef<HTMLElement>(null);
  const [showMesh,setShowMesh]=useState(false);
  const [portraitIdle,setPortraitIdle]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&Object.keys(initial.values).length===0);
  const [recording,setRecording]=useState(false);
  const [mic,setMic]=useState<'off'|'opening'|'on'>('off');
  const [status,setStatus]=useState<Pair|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [importing,setImporting]=useState(false);
  const [layersToAssign,setLayersToAssign]=useState<LayerPng[]|null>(null);
  const [pngIssue,setPngIssue]=useState<string|null>(null);
  const [portraitIssue,setPortraitIssue]=useState<Pair|null>(null);
  const [portraitBusy,setPortraitBusy]=useState(false);
  const [portraitSource,setPortraitSource]=useState<PortraitSource|null>(null);
  const [correcting,setCorrecting]=useState(false);
  const [canvasEpoch,setCanvasEpoch]=useState(0);
  const can=useRef<HTMLCanvasElement|null>(null);
  const player=useRef<IkiPlayer|null>(null);
  const live=useRef({idle,tracking,pose,quickExpression,steer,portraitIdle});
  live.current={idle,tracking,pose,quickExpression,steer,portraitIdle};
  const outline=useRef<HTMLCanvasElement|null>(null);
  const action=useRef<{kind:StageAction;model:IkiModel;start:number}|null>(null);
  const movie=useRef<AbortController|null>(null);
  const movieFrame=useRef<((time:number)=>void)|null>(null);
  const micRequest=useRef<AbortController|null>(null);
  const micLevel=useRef<(()=>number)|null>(null);
  const speaking=useRef(false);
  const gaze=useRef<{x:number;y:number}|null>(null);
  const capture=useRef(false);
  const portraitRequest=useRef<AbortController|null>(null);
  const portraitActions=useRef<Partial<Record<PortraitAction,{model:IkiModel; start:number}>>>({});

  useEffect(()=>()=>portraitRequest.current?.abort(),[]);
  useEffect(()=>()=>{
    movie.current?.abort();micRequest.current?.abort();micLevel.current=null;
  },[]);
  useEffect(()=>{
    movie.current?.abort();
    stopMic();
    action.current=null;
    setDialogueModel(null);
  },[model]);
  useEffect(()=>{
    // 页面转入后台时停止采样，避免离开画布后麦克风仍在取音量。
    function pauseMicrophone(){if(document.hidden&&micRequest.current)stopMic();}
    document.addEventListener('visibilitychange',pauseMicrophone);
    return()=>document.removeEventListener('visibilitychange',pauseMicrophone);
  },[]);

  useEffect(()=>{
    if(!initial.imported)return;
    let dead=false;
    modelStore('read').then(m=>{if(!dead&&m)setExternal(m);}).catch(()=>{}).finally(()=>{if(!dead)setRestoring(false);});
    return ()=>{dead=true;};
  },[initial.imported]);

  useEffect(()=>{
    if(restoring)return;
    if(external){builtInWarm.current=null;setModel(external);return;}
    let cancelled=false;
    const timer=window.setTimeout(()=>{
      setLoading(true);setError(null);
      (warm?warmTemplate(look):templateModel(look)).then(m=>{
        if(cancelled)return;
        // 按实际装配的模板识别小暖，导入同名模型仍沿用普通动作。
        builtInWarm.current=warm?m:null;
        setModel(m);
      }).catch((e:unknown)=>{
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
    // 前倾和元音只改预览副本，滑杆、草稿和导出始终引用未增加形变的原模型。
    const preview=dialogue?prepareRig(structuredClone(model)):model;
    const valid=new Map(preview.parameters.map(p=>[p.id,p]));
    // 只给预览用的动作引擎配表情，不修改原模型；混合后再计算发丝物理。
    const previewExpressions=expressions.flatMap(({id,name,values})=>{
      const parameters=Object.entries(values).flatMap<IkiExpressionParameter>(([parameter,value])=>{
        const param=valid.get(parameter);
        if(!param)return [];
        const target=Math.max(param.min,Math.min(param.max,value));
        // 眼睑保留待机眨眼；眉高、低头和偏视在当前待机值上叠加。
        if(parameter===P.EyeOpenLeft||parameter===P.EyeOpenRight)return [{parameter,value:target,blend:'multiply'}];
        if(parameter===P.BrowLeftY||parameter===P.BrowRightY||parameter===P.AngleY||parameter===P.EyeballX){
          return [{parameter,value:target-param.default,blend:'add'}];
        }
        return [{parameter,value:target,blend:'overwrite'}];
      });
      return parameters.length?[{id,description:name[1],parameters,fadeIn:0,fadeOut:0}]:[];
    });
    const motion=new IkiMotion({...model,expressions:previewExpressions},id=>instance.getParameter(id),(id,value)=>instance.setParameter(id,value));
    let manual=false;
    let activePreset:string|null=null;
    let previousPose:Record<string,number>={};
    const mesh=createStageMesh(preview);
    const windOutputs=(model.physics??[]).flatMap(rig=>{
      const input=physicsInputs(rig).find(driver=>driver.parameter===P.AmbientSway);
      return input?[{id:rig.output.parameter,scale:rig.output.scale*input.weight}]:[];
    });
    const temporary=new Map<string,number>();
    let aimX=0,aimY=0;
    let nextBlink=0,blinkStart=-Infinity,breathStart=0;
    const isPortrait=model.generator?.tool===SINGLE_PORTRAIT_TOOL;
    // 预览叠层每帧先还原输入，再计算滑杆、待机与短动作；不读回这些临时值做保存。
    function overlay(id:string,value:number,offset=false){
      if(!valid.has(id))return;
      const before=instance.getParameter(id);
      if(!temporary.has(id))temporary.set(id,before);
      // IkiPlayer 按模型声明的范围限制写入；叠加越界时只显示到边界。
      instance.setParameter(id,offset?before+value:value);
    }
    function tick(time:number){
      if(gone||!visible||!canvas)return;
      for(const [id,value] of temporary)instance.setParameter(id,value);
      temporary.clear();
      const {idle:animate,pose:values,tracking:follow,quickExpression:preset,steer:drive,portraitIdle:relax}=live.current;
      const switchedPreset=preset!==null&&values!==previousPose;
      if(animate){
        if(switchedPreset){
          // 切表情仍替换整套静态姿势，包括待机不会覆盖的旧手调参数。
          for(const id of Object.keys(previousPose)){
            const param=valid.get(id);
            if(param&&values[id]===undefined)instance.setParameter(id,param.default);
          }
        }
        if(preset!==activePreset){
          if(preset===null||!motion.playExpression(preset))motion.stopExpression();
          activePreset=preset;
        }
        motion.update(time);manual=false;
      }else {
        if(activePreset!==null){
          // 暂停时先结清引擎表情，再写静态姿势；恢复待机时不让旧表情覆盖手调值。
          motion.stopExpression();motion.update(time);activePreset=null;
        }
        // 单图每帧回到静止参数，防止短动作被打断后残留；静态换表情时清掉旧姿势。
        if(!manual||switchedPreset||model?.generator?.tool===SINGLE_PORTRAIT_TOOL){model!.parameters.forEach(p=>instance.setParameter(p.id,p.default));manual=true;}
        for(const [id,value] of Object.entries(values)) if(valid.has(id))instance.setParameter(id,value);
      }
      previousPose=values;
      if(follow&&gaze.current){ overlay(P.EyeballX,gaze.current.x*.68);overlay(P.EyeballY,gaze.current.y*.55); }
      if(drive&&!isPortrait){
        const target=gaze.current;
        aimX+=((target?.x??0)-aimX)*.14;
        aimY+=((target?.y??0)-aimY)*.14;
        // 松手、离开或回正时收敛到精确的基准，不持续写入极小的变形量。
        if(!target&&Math.abs(aimX)<.004)aimX=0;
        if(!target&&Math.abs(aimY)<.004)aimY=0;
        if(aimX){
          overlay(P.AngleX,aimX*8,true);overlay(P.AngleZ,aimX*3,true);
          overlay(P.BodyAngleX,aimX*3,true);overlay(P.BodyAngleZ,aimX*2,true);
        }
        if(aimY)overlay(P.AngleY,aimY*6,true);
      }else {aimX=0;aimY=0;}
      const move=action.current;
      if(move?.model===model&&move.kind==='nod'&&model===builtInWarm.current){
        const ms=time-move.start;
        if(ms>=1500)action.current=null;
        else if(ms>=0){
          // 前 150 毫秒看向正前方，稳住视线半秒后才点头；抬头时嘴角才跟上。
          const focus=nodRamp(ms,0,150)-nodRamp(ms,1250,1500);
          const dip=nodRamp(ms,650,860)-nodRamp(ms,900,1250);
          const smile=nodRamp(ms,1070,1250)-nodRamp(ms,1250,1500);
          overlay(P.EyeballX,instance.getParameter(P.EyeballX)*(1-focus));
          overlay(P.EyeballY,instance.getParameter(P.EyeballY)*(1-focus));
          overlay(P.AngleY,-6.7*dip,true);
          // 只叠加嘴角，不占用口型；动作结束后临时值随帧还原。
          overlay(P.MouthForm,.22*smile,true);
        }
      }else if(move?.model===model){
        const phase=(time-move.start)/(move.kind==='breeze'?1400:760);
        if(phase>=1)action.current=null;
        else if(phase>=0){
          const lift=Math.sin(Math.PI*phase);
          if(move.kind==='nod')overlay(P.AngleY,-10*lift,true);
          else if(move.kind==='tilt')overlay(P.AngleZ,10*lift,true);
          else if(move.kind==='greet'){
            overlay(P.BodyAngleY,-4*lift,true);overlay(P.AngleZ,7*Math.sin(2*Math.PI*phase),true);
            overlay(P.MouthOpen,.46*lift,true);
          }else {
            const gust=.72*lift*Math.sin(6*Math.PI*phase);
            overlay(P.AmbientSway,gust,true);
            // 暂停常规待机时也可预览微风，用模型声明的发丝输出映射做临时偏移。
            for(const output of windOutputs)overlay(output.id,gust*output.scale,true);
          }
        }
      }
      if(isPortrait&&relax){
        if(!nextBlink){breathStart=time;nextBlink=time+3000+Math.random()*2000;}
        if(time>=nextBlink){blinkStart=time;nextBlink=time+3000+Math.random()*2000;}
        const phase=(time-blinkStart)/200;
        if(phase>=0&&phase<1){
          const amount=1-Math.sin(Math.PI*phase);
          for(const id of [P.EyeOpenLeft,P.EyeOpenRight])overlay(id,(values[id]??1)*amount);
        }
        // 只有具备面部网格的单图能微动俯仰；不移动原图的身体或背景。
        if(!portraitActions.current.nod)overlay(P.AngleY,.7*Math.sin((time-breathStart)/590),true);
      }else {nextBlink=0;blinkStart=-Infinity;}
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
      const level=micLevel.current?.();
      if(level!==undefined)overlay(P.MouthOpen,Math.max(instance.getParameter(P.MouthOpen),level));
      else if(speaking.current)overlay(P.MouthOpen,.16+.48*Math.abs(Math.sin(time/74)));
      if(dialogue&&dialogueFrame.current){
        for(const [id,value] of Object.entries(dialogueFrame.current()))overlay(id,value);
      }
      if(outline.current)mesh(outline.current,canvas,instance,time);
      movieFrame.current?.(time);
      if(capture.current) {
        capture.current=false;
        canvas.toBlob(blob=>{if(blob)saveFile(blob,'pingx-avatar.png');else setStatus(['截图失败，请重试','Snapshot failed. Try again.']);},'image/png');
      }
      raf=requestAnimationFrame(tick);
    }
    function visibility(){visible=!document.hidden;if(!visible){cancelAnimationFrame(raf);instance.stop();}else if(!gone){instance.start();raf=requestAnimationFrame(tick);}}
    setLoading(true);setError(null);
    instance.load(preview).then(result=>{
      if(gone||result.superseded)return;
      if(result.failedTextures.length)throw new Error('Texture load failed');
      document.addEventListener('visibilitychange',visibility);
      if(visible){instance.start();raf=requestAnimationFrame(tick);}
      setLoading(false);
    }).catch((err:unknown)=>{if(!gone){setError(err instanceof Error?err.message:String(err));setLoading(false);}});
    return()=>{gone=true;cancelAnimationFrame(raf);instance.cancelLoad();instance.stop();document.removeEventListener('visibilitychange',visibility);};
  },[model,canvasEpoch,dialogue]);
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
    setError(null);setChat(false);setExternal(next);setQuickExpression(null);setPose({});setIdle(next.generator?.tool!==SINGLE_PORTRAIT_TOOL);setTab('pose');
    if(next.generator?.tool===SINGLE_PORTRAIT_TOOL)setPortraitIdle(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    setStatus(['导入成功。文件未上传。','Imported locally. No files were uploaded.']);
  }
  /** 单图入口：选图即在本机分析，失败或取消时保留原来的角色。 */
  async function loadSinglePortrait(file?:File){
    if(!file||portraitRequest.current||importing)return;
    const request=new AbortController();
    portraitRequest.current=request;
    setPortraitBusy(true);setPortraitIssue(null);setPortraitSource(null);
    try {
      const {makeSinglePortrait}=await import('./singlePortrait');
      const portrait=await makeSinglePortrait(file,request.signal,setPortraitSource);
      if(request.signal.aborted)return;
      showPortrait(portrait);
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
  /** 识别和手调都走原来的单图导入路径，失败前不替换正在编辑的角色。 */
  function showPortrait(portrait:IkiModel){
    setTracking(false);setSteer(false);openImported(portrait);
    setStatus(portrait.parameters.some(param=>param.id===P.AngleX)
      ? ['角色已生成。可调转头和歪头，也可预览点头、眨眼或张嘴。','Avatar ready. Adjust turn or tilt, or preview a nod, blink or mouth opening.']
      : ['角色已生成。当前图片暂不支持转头、点头或歪头，可以预览眨眼和张嘴。','Avatar ready. Head poses are unavailable for this image, but it can blink and open its mouth.']);
  }
  async function applyPortraitMarks(marks:PortraitMarks){
    if(!portraitSource)return;
    const {adjustSinglePortrait}=await import('./singlePortrait');
    const model=adjustSinglePortrait(portraitSource,marks);
    setPortraitSource({...portraitSource,correction:marks});
    setCorrecting(false);setPortraitIssue(null);showPortrait(model);
  }
  function updateParam(p:IkiParameter,value:number){
    // 转头和歪头滑杆不打断短动作；手动调眼睛或嘴时仍结束短动作。
    if(!portraitHeadParameters.has(p.id))portraitActions.current={};
    setIdle(false);setPortraitIdle(false);setQuickExpression(null);setPose(values=>({...values,[p.id]:value}));player.current?.setParameter(p.id,value);
  }
  /** 应用快速表情的静态参数供保存；只切换预览表情，不改待机和跟随开关。 */
  function selectQuickExpression(expression:QuickExpression){
    setQuickExpression(expression.id);setPose(expression.values);
  }
  function changeExpression(values:Record<string,number>){
    portraitActions.current={};action.current=null;setTracking(false);setSteer(false);setIdle(false);setPortraitIdle(false);setQuickExpression(null);setPose(values);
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
  /** 只收起覆盖画布的工具浮层，并把焦点还给入口；窄屏工具仍留在页面流里。 */
  function closeFloatingTools(){
    const panel=toolsPanel.current;
    if(!panel?.open||getComputedStyle(panel).position!=='absolute')return false;
    panel.open=false;
    toolsTrigger.current?.focus({preventScroll:true});
    return true;
  }
  /** 启动一次固定三秒的本地录制；切模型、关闭页面或取消时停止。 */
  async function recordStage(format:StageFormat){
    if(!ready||!can.current||movie.current)return;
    const controller=new AbortController();
    movie.current=controller;setRecording(true);setStatus(['正在录制 3 秒…','Recording a 3-second clip…']);
    // 开始录制后让出画布，并显示浮层下的录制状态与取消入口。
    closeFloatingTools();
    try{
      const {openStageRecording}=await import('./stageMedia');
      const {frame,result}=await openStageRecording(can.current,format,background,controller.signal);
      movieFrame.current=frame;
      const blob=await result;
      if(!controller.signal.aborted){
        saveFile(blob,'pingx-avatar.'+format);
        setStatus(['录制完成。未上传素材。','Recording complete. Nothing was uploaded.']);
      }
    }catch(error){
      if(controller.signal.aborted)setStatus(['已取消录制。','Recording cancelled.']);
      else if(error instanceof Error&&error.message==='alpha-unsupported')setStatus(['这里不能录透明 WebM；可录透明 GIF，或切换背景录 WebM。','Transparent WebM is unavailable. Record GIF or select another background.']);
      else if(error instanceof Error&&error.message==='unsupported')setStatus(['当前浏览器不支持 WebM 录制，可以改录 GIF。','WebM recording is not supported. Try GIF instead.']);
      else setStatus(['没能录完，请保持页面可见再试。','Recording did not complete. Keep the page visible and try again.']);
    }finally{movieFrame.current=null;movie.current=null;setRecording(false);}
  }
  /** 关闭麦克风并断开媒体轨道，不影响手动嘴型或静态保存。 */
  function stopMic(){
    micRequest.current?.abort();micRequest.current=null;micLevel.current=null;setMic('off');
  }
  async function toggleMic(){
    if(micRequest.current){stopMic();return;}
    if(!ready||!byId.has(P.MouthOpen))return;
    const controller=new AbortController();
    micRequest.current=controller;setMic('opening');
    try{
      const {openStageMicrophone}=await import('./stageMedia');
      if(controller.signal.aborted)return;
      const sample=await openStageMicrophone(controller.signal);
      if(controller.signal.aborted)return;
      micLevel.current=sample;
      setMic('on');setStatus(['口型只使用本机麦克风音量，不录音、不上传。','Lip sync uses local microphone levels only. No audio is saved or uploaded.']);
    }catch(error){
      if(controller.signal.aborted)return;
      stopMic();
      const blocked=error instanceof DOMException&&error.name==='NotAllowedError';
      setStatus(blocked?
        ['未获麦克风权限，可在浏览器设置里允许后重试。','Microphone permission was denied. Allow it in browser settings to retry.']:
        ['无法启动麦克风，请检查设备和浏览器权限。','Could not start the microphone. Check your device and browser permissions.']);
    }
  }
  /** 指针只写预览坐标；触屏拖动也不接管页面纵向滚动。 */
  function pointer(event:PointerEvent<HTMLCanvasElement>){
    if(!tracking&&!steer)return;
    const r=event.currentTarget.getBoundingClientRect();
    gaze.current={x:Math.max(-1,Math.min(1,((event.clientX-r.left)/r.width)*2-1)),y:Math.max(-1,Math.min(1,1-((event.clientY-r.top)/r.height)*2))};
  }
  const byId=new Map(model?.parameters.map(p=>[p.id,p]));
  const advanced=model?.parameters.filter(p=>!alreadyGrouped.has(p.id)&&!springOutputs.has(p.id))??[];
  const slider=(parameter:IkiParameter)=><Range key={parameter.id} name={labels[parameter.id]?l(labels[parameter.id]):parameter.name??parameter.id} value={pose[parameter.id]??parameter.default} min={parameter.min} max={parameter.max} step={parameter.max-parameter.min>6?.5:.01} onChange={value=>updateParam(parameter,value)}/>;
  const selectPreset=(id:Look['preset'])=>{setChat(false);setExternal(null);setWarm(false);setLook(normalizeLook({preset:id}));setQuickExpression(null);setPose({});};
  const selectWarm=()=>{setExternal(null);setWarm(true);setLook(warmLook);setQuickExpression(null);setPose({});};
  const ready=!!model&&!loading&&!error;
  const hasMesh=model?.parts.some(part=>!!part.mesh)??false;
  const canSteer=([P.AngleX,P.AngleY,P.AngleZ,P.BodyAngleX,P.BodyAngleZ] as string[]).some(id=>byId.has(id));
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
    <div className={'av-layout'+(chat?' av-chat-active':'')}>
      <section className="av-single-entry" aria-label={t('单图生成角色','Create from one image')}>
        <div>
          <h2>{t('从单张立绘生成','Create from one picture')}</h2>
          <p>{t('使用单人正脸立绘，露出双眼和嘴。图片不会上传。','Use a front-facing portrait with both eyes and mouth visible. Nothing is uploaded.')}</p>
          {portraitBusy&&<p role="status">{t('正在识别眼睛和嘴…','Finding the eyes and mouth…')}</p>}
          {portraitIssue&&<p role="alert">{l(portraitIssue)}</p>}
        </div>
        <label className="av-file av-single-pick" aria-disabled={portraitBusy||importing}>
          {t('选择一张立绘','Choose one picture')}
          <input type="file" aria-label={t('选择一张立绘','Choose one picture')} accept=".png,.jpg,.jpeg,.webp" disabled={portraitBusy||importing}
            onChange={event=>{void loadSinglePortrait(event.currentTarget.files?.[0]);event.currentTarget.value='';}}/>
        </label>
        {portraitSource&&<button type="button" disabled={portraitBusy||importing} onClick={()=>setCorrecting(true)}>{t('手动微调五官','Adjust facial points')}</button>}
      </section>
      <section className={portraitTurn||portraitTilt?'av-center av-center-with-turn':'av-center'} aria-label={t('实时预览','Live preview')}>
        <div className="av-stage-frame">
          <div className="av-stage" data-background={background} data-testid="avatar-stage"><div className="av-stage-label"><span/> {ready?'LIVE / IKI':'AVATAR PREVIEW'}</div>
            <canvas ref={can} className="av-canvas" width={576} height={672} onPointerDown={pointer} onPointerMove={pointer} onPointerUp={event=>{if(event.pointerType!=='mouse')gaze.current=null;}} onPointerCancel={()=>{gaze.current=null;}} onLostPointerCapture={event=>{if(event.pointerType!=='mouse')gaze.current=null;}} onPointerLeave={()=>{gaze.current=null;}} onDoubleClick={()=>{gaze.current=null;}} aria-label={t('数字人预览画布','Avatar preview canvas')}/>
            {showMesh&&hasMesh&&<canvas ref={outline} className="av-canvas av-mesh" aria-hidden="true"/>}
            {loading&&<div className="av-stage-status" role="status">{t('正在装配角色…','Preparing character…')}</div>}
            {error&&<div className="av-stage-status" role="alert">{error==='WebGL2'?t('当前浏览器无法启动 WebGL2。可试试新版 Edge 或 Chrome。','WebGL2 is unavailable. Try a recent Edge or Chrome.'):t('角色未能加载：','Could not load the avatar: ')+error}</div>}
          </div>
          <details hidden={dialogue} ref={toolsPanel} className="av-stage-tools" onKeyDown={event=>{
            if(event.key==='Escape'&&!event.defaultPrevented&&closeFloatingTools())event.preventDefault();
          }}>
            <summary ref={toolsTrigger}>{t('舞台工具','Stage tools')}</summary>
            <div>
              <div className="av-stage-background"><label htmlFor={backgroundId}>{t('舞台背景','Background')}</label>
                <select id={backgroundId} value={background} onChange={event=>setBackground(event.currentTarget.value as StageBackground)}>
                  {stageBackgrounds.map(item=><option key={item.id} value={item.id}>{l(item.name)}</option>)}
                </select>
              </div>
              <label><input type="checkbox" checked={showMesh} disabled={!ready||!hasMesh} onChange={event=>setShowMesh(event.currentTarget.checked)}/>{t('显示形变网格','Show deformation mesh')}</label>
              {!singlePortrait&&<label><input type="checkbox" checked={steer} disabled={!ready||!canSteer} onChange={event=>{setSteer(event.currentTarget.checked);gaze.current=null;}}/>{t('指针头身联动','Head and body follow pointer')}</label>}
              {singlePortrait&&<label><input type="checkbox" checked={portraitIdle} onChange={event=>setPortraitIdle(event.currentTarget.checked)}/>{t('自动眨眼与微动','Auto blink and subtle idle')}</label>}
              {!singlePortrait&&<div className="av-stage-tool-buttons av-stage-short-actions">
                {shortActions.map(item=><button key={item.id} type="button" disabled={!ready||!item.params.some(id=>byId.has(id))} onClick={()=>{if(model)action.current={kind:item.id,model,start:performance.now()};}}>{l(item.name)}</button>)}
              </div>}
              <button type="button" aria-pressed={mic==='on'} disabled={!micRequest.current&&(!ready||!byId.has(P.MouthOpen))} onClick={()=>void toggleMic()}>
                {mic==='on'?t('关闭麦克风','Turn off microphone'):mic==='opening'?t('取消麦克风授权','Cancel microphone request'):t('麦克风驱动口型','Microphone lip sync')}
              </button>
              <div className="av-stage-tool-buttons">{recording?
                <button type="button" onClick={()=>movie.current?.abort()}>{t('取消录制','Cancel recording')}</button>:<>
                  <button type="button" disabled={!ready} onClick={()=>void recordStage('webm')}>{t('录制 WebM','Record WebM')}</button>
                  <button type="button" disabled={!ready} onClick={()=>void recordStage('gif')}>{t('录制 GIF','Record GIF')}</button>
                </>}
              </div>
            </div>
          </details>
          {/* 收起工具时仍能停止正在使用的媒体；控件在画布外，不进入截图和录制。 */}
          {(mic!=='off'||recording)&&<div className="av-stage-session" role="group" aria-label={t('使用中的舞台工具','Active stage tools')}>
            {mic!=='off'&&<div><span>{mic==='on'?t('麦克风已开','Mic on'):t('等待授权','Awaiting permission')}</span>
              <button type="button" onClick={()=>{stopMic();toolsTrigger.current?.focus({preventScroll:true});}}>{mic==='on'?t('关闭麦克风','Turn off microphone'):t('取消麦克风授权','Cancel microphone request')}</button></div>}
            {recording&&<div><span>{t('录制中','Recording')}</span>
              <button type="button" onClick={()=>{movie.current?.abort();toolsTrigger.current?.focus({preventScroll:true});}}>{t('取消录制','Cancel recording')}</button></div>}
          </div>}
        </div>
        {ready&&(portraitTurn||portraitTilt)&&<div className="av-single-turn">
          {portraitTurn&&slider(portraitTurn)}
          {portraitTilt&&slider(portraitTilt)}
        </div>}
        <div className="av-stage-actions">
          {warm&&!external&&!chat&&<button type="button" className="av-primary" disabled={!dialogue&&(!ready||recording||mic!=='off'||model!==builtInWarm.current)} aria-pressed={dialogue} onClick={()=>{
            closeFloatingTools();action.current=null;gaze.current=null;
            setDialogueModel(dialogue?null:model);
          }}>{dialogue?t('回到编辑','Back to editing'):t('对话与倾听','Dialogue & listening')}</button>}
          {AvatarChat&&warm&&!external&&!dialogue&&<button type="button" className={chat?'':'av-primary'} disabled={!ready} aria-pressed={chat} onClick={()=>{setChat(!chat);if(chat){speaking.current=false;changeExpression({});}}}>{chat?t('回到编辑','Back to editing'):t('和小暖聊聊','Chat with Xiaonuan')}</button>}
          {!dialogue&&<>
          {singlePortrait?<>
            {portraitCanNod&&<button type="button" disabled={!ready} onClick={()=>previewPortrait('nod')}>{t('预览点头','Preview nod')}</button>}
            <button type="button" disabled={!ready} onClick={()=>previewPortrait('blink')}>{t('预览眨眼','Preview blink')}</button>
            <button type="button" disabled={!ready} onClick={()=>previewPortrait('mouth')}>{t('预览张嘴','Preview mouth opening')}</button>
          </>:<>
            <label><input type="checkbox" checked={idle} onChange={e=>setIdle(e.currentTarget.checked)}/>{t('待机动作','Idle motion')}</label>
            <label><input type="checkbox" checked={tracking} onChange={e=>setTracking(e.currentTarget.checked)}/>{t('视线跟随','Follow pointer')}</label>
          </>}
          <button type="button" disabled={!ready} onClick={()=>changeExpression({})}>{t('重置姿势','Reset pose')}</button>
          </>}
        </div>
        <div className="av-save"><button className="av-primary" type="button" disabled={!ready} onClick={()=>void storeDraft()}>{t('保存到本机','Save locally')}</button><button type="button" disabled={!ready} onClick={()=>{capture.current=true;}}>{t('记录效果 · PNG','Capture PNG')}</button><button type="button" disabled={!ready} onClick={exportModel}>{t('导出 .iki','Export .iki')}</button></div>
        <p role="status" className="av-message">{status?l(status):importing?t('正在读取本机素材…','Reading local files…'):t('保存只在此浏览器。导出 .iki 可以带到另一台设备。','Your draft stays in this browser. Export an .iki file to move it.')}</p>
      </section>
      <aside className="av-right" aria-label={t('参数面板','Parameter panel')}>
        {dialogue?<Suspense fallback={<p role="status">{t('正在准备播放…','Preparing playback…')}</p>}>
          {ready&&<DialoguePanel zh={zh} frame={dialogueFrame} canvas={can}/>}
        </Suspense>:chat&&AvatarChat?<Suspense fallback={<p role="status">{t('正在打开聊天…','Opening chat…')}</p>}><AvatarChat zh={zh} onMood={chatMood} onSpeaking={active=>{speaking.current=active;}}/></Suspense>:<><div className="av-panel-head"><h2>{t('参数控制','Parameters')}</h2><span>{model?.parameters.filter(p=>!springOutputs.has(p.id)&&!inPortraitPreview(p.id)).length??'–'} {t('项','knobs')}</span></div>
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
      <aside className="av-left" aria-label={t('模板与表情','Presets and expressions')}>
        <section><h2>{t('形象模板','Character presets')}</h2><button type="button" className={'av-preset'+(!external&&warm?' active':'')} aria-pressed={!external&&warm} disabled={portraitBusy} onClick={selectWarm}><i style={{background:'#9f6245',borderColor:'#efb04f'}}/>{t('小暖','Xiaonuan')}</button>{presets.map(p=><button key={p.id} type="button" className={'av-preset'+(!external&&!warm&&look.preset===p.id?' active':'')} aria-pressed={!external&&!warm&&look.preset===p.id} disabled={portraitBusy} onClick={()=>selectPreset(p.id)}><i style={{background:p.hair,borderColor:p.accent}}/>{zh?p.zh:p.en}</button>)}</section>
        {!singlePortrait&&<section><h2>{t('快速表情','Expressions')}</h2>{expressions.map(e=>{
          const active=quickExpression===e.id;
          return <button key={e.id} type="button" className={'av-expression'+(active?' active':'')} aria-pressed={active}
            disabled={!ready} onClick={()=>selectQuickExpression(e)}>{l(e.name)}</button>;
        })}</section>}
        <section className="av-import"><h2>{t('导入自己的素材','Import your art')}</h2>
          <label className="av-file">{t('导入分层图片','Import layered images')}<input type="file" aria-label={t('导入分层 PNG','Import layered PNGs')} accept=".png,image/png" multiple disabled={importing||portraitBusy} onChange={event=>{void loadFiles(Array.from(event.currentTarget.files??[]),'png');event.currentTarget.value='';}}/></label>
          <small>{t('脸、左眼、右眼和嘴各一张。请从同尺寸画布导出透明 PNG，保留每个部位的位置，不用改文件名。','Start with a face, left eye, right eye and mouth. Export transparent PNGs on the same canvas, with each part in place. No renaming needed.')}</small>
          {pngIssue&&<p className="av-import-error" role="alert">{pngIssue}</p>}
          <label className="av-file">{t('打开 .iki 模型','Open .iki model')}<input type="file" aria-label={t('打开 .iki 模型','Open .iki model')} accept=".iki,.json" disabled={importing||portraitBusy} onChange={event=>{void loadFiles(Array.from(event.currentTarget.files??[]),'iki');event.currentTarget.value='';}}/></label>
        </section>
      </aside>
    </div>
    {correcting&&portraitSource&&<PortraitLandmarks source={portraitSource} zh={zh} onApply={applyPortraitMarks} onDismiss={()=>setCorrecting(false)}/>}
    {layersToAssign&&<LayerImport files={layersToAssign} zh={zh}
      onCreate={async (layers, roles)=>openImported(await importParts(layers,roles))}
      onDismiss={()=>setLayersToAssign(null)}/>}
  </main>;
}
