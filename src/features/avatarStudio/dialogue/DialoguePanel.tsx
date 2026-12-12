import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { Playback, clip, moods, type Progress, type Settings, type StageFrame } from './playback';
import { createLine, createPerformance, lineTiming } from './performance';
import { samples, credits } from './media';
import type { Mode } from './speech';
import license from './Silero-LICENSE.txt?raw';
import './dialogue.css';

type Props={zh:boolean;frame:MutableRefObject<StageFrame|null>;canvas:RefObject<HTMLCanvasElement>};
const labels:Record<string,[string,string]>={
 happy:['开心','Happy'],care:['关心','Caring'],unsure:['犹豫','Hesitant'],low:['失落','Sad'],neutral:['自然','Neutral'],
 speaking:['说话中','Speaking'],look:['看向对方','Looking over'],listen:['正在听','Listening'],duck:['放轻声音','Speaking softly'],rest:['已说完','Finished'],
 normal:['轻声接续','Listen for a follow-up'],classic:['先听一下','Wait for speech'],quick:['一开口就停','Stop immediately'],gaze:['只回视','Look only'],
 fixed:['定时','Fixed'],phrase:['随停顿','Pauses'],reply:['等回应','Wait for reply'],accent:['随语气','Emphasis'],
 raw:['按音量','Volume'],tuned:['按首字','Initial'],round:['双唇音＋圆唇','Lip contact + rounding'],closed:['仅双唇音','Lip contact'],plain:['按音量开合','Volume'],
 long:['长句 · 请让我补充两句','Long interruption'],file:['导入录音','Local WAV'],mic:['自己开口','Live microphone'],
 en:['嗯，我在。','嗯，我在。'],a:['啊，我在。','啊，我在。'],line:['我知道了。','我知道了。'],
};
const english=['Interruption','Later interruption','Brief response','Two-part interruption','Single word','Music only','Fan + whisper','Guitar + whisper','Fan only','Guitar only'];

export default function DialoguePanel({zh,frame,canvas}:Props){
 const t=(cn:string,en:string)=>zh?cn:en;
 const name=(id:string)=>labels[id]?.[zh?0:1]??id;
 const [key,setKey]=useState('long'),[mode,setMode]=useState<Mode>('normal');
 const [file,setFile]=useState<File>(),[running,setRunning]=useState(false);
 const [progress,setProgress]=useState<Progress>(),[message,setMessage]=useState('');
 const [options,setOptions]=useState<Settings>(()=>({kind:'happy',pace:'accent',mask:matchMedia('(prefers-reduced-motion: reduce)').matches?0:7,
   steady:true,follow:true,through:true,seal:true,contact:'round',level:1,shape:'round'}));
 const live=useRef(options);live.current=options;
 const run=useRef<Playback|null>(null),preview=useRef<AbortController|null>(null);
 const sample=samples.find(s=>s.key===key);
 const short=key==='en'||key==='a'||key==='line';
 const wav=key==='long'||key==='file';
 const [position,setPosition]=useState(.58);
 function update(patch:Partial<Settings>){setOptions(o=>({...o,...patch}))}
 // 离开面板、隐藏页面和切换输入都立即取消本轮，解除对工作室画布的覆盖。
 function close(){
   run.current?.close();run.current=null;preview.current?.abort();preview.current=null;
   frame.current=null;
 }
 function stop(){
   close();setRunning(false);setProgress(undefined);setMessage('');
 }
 useEffect(()=>{
   function hide(){if(document.hidden)stop()}
   function escape(e:KeyboardEvent){if(e.key==='Escape')stop()}
   document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',stop);
   window.addEventListener('keydown',escape);
   return ()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',stop);window.removeEventListener('keydown',escape);close()};
 },[]);
 function choose(id:string){stop();setKey(id);setPosition(id==='line'?2.06:.58)}
 function fail(error:unknown){
   stop();
   const text=error instanceof Error?error.message:'';
   setMessage(zh&&/[\u4e00-\u9fff]/.test(text)?text:t('无法播放，请检查音频设备。','Cannot play. Check the audio device.'));
 }
 // 分段重说和预设回复都由用户再次触发，不能在让话之后自动接回。
 function play(source=key,offset=0,series=false){
   stop();
   if(matchMedia('(max-width:660px)').matches)canvas.current?.scrollIntoView({block:'start'});
   try{
     let previous=-1;
     const current=new Playback({key:source,mode,file:source==='file'?file:undefined,offset,series,settings:()=>live.current,
       progress:p=>{
         if(run.current!==current)return;
         if(p.at-previous>.055||p.at>=p.total){previous=p.at;setProgress(p)}
       },
       done:()=>{if(run.current===current){close();setRunning(false);setMessage(t('已结束','Finished'))}},
       fail:err=>{if(run.current===current)fail(err)}
     });
     run.current=current;frame.current=()=>current.frame();setRunning(true);void current.start();
   }catch(e){fail(e)}
 }
 // 定格只预览姿势，不启动音频。滑动期间沿用同一份台词参数。
 async function freeze(at:number){
   stop();setPosition(at);
   const op=preview.current=new AbortController();
   try{
     const c=await clip(key==='en'||key==='a'||key==='line'?key:'host',op.signal);
     if(op.signal.aborted)return;
     if(short){
       const draw=createLine(c,key!=='line');
       frame.current=()=>draw(at,live.current.kind,live.current.level,key==='en'&&live.current.shape==='round'?'tuned':live.current.shape);
     }else{
       const draw=createPerformance(c);
       frame.current=()=>draw(at,[],false,{...live.current,spans:[],duration:c.pcm.length/c.sr});
     }
     setMessage(t('定格','Still')+' · '+at.toFixed(3)+' s');
   }catch(e){if(!op.signal.aborted)fail(e)}
 }
 const option=(id:string)=> <option key={id} value={id}>{name(id)}</option>;
 const active=running&&progress;
 const canListen=mode==='normal'||mode==='classic';
 const checkbox=(label:string,checked:boolean,onChange:()=>void,disabled=false)=>
   <label><input type="checkbox" checked={checked} onChange={onChange} disabled={disabled}/>{label}</label>;
 const through=canListen&&options.kind!=='neutral'&&!!(options.mask&2)&&options.steady&&options.follow;
 return <section className="av-dialogue">
   <h2>{t('对话与倾听','Dialogue & listening')}</h2>
   <select aria-label={t('选择台词','Select a scene')} value={key} onChange={e=>choose(e.target.value)}>
     <optgroup label={t('对话','Conversation')}>{option('long')}{samples.map((s,i)=><option key={s.key} value={s.key}>{zh?s.name:english[i]}</option>)}</optgroup>
     <optgroup label={t('本机输入','Local input')}>{option('file')}{option('mic')}</optgroup>
     <optgroup label={t('首字口型 · 一句四演','Vowels & moods')}>{['en','a','line'].map(option)}</optgroup>
   </select>
   {key==='file'&&<><input type="file" aria-label={t('选择本机 WAV','Select local WAV')} accept=".wav,audio/wav" onChange={e=>{stop();setFile(e.target.files?.[0])}}/>
     <small>{t('单声道 16 位 PCM WAV，0.1–8 秒，8–96 kHz，最多 2 MiB。只在本机分析。','Mono PCM16 WAV, 0.1–8 s, 8–96 kHz, up to 2 MiB. On-device only.')}</small></>}
   {key==='mic'&&<small>{t('点开麦后才采音。请戴耳机，声音不回放、不上传。让话或离开即关麦。','Use headphones. Capture starts only on request and stops on yielding or leaving. No upload or playback.')}</small>}
   <div className="av-dialogue-caption" role="status">
     <b>{active?name(active.state):running?t('正在准备播放…','Preparing…'):message||t('准备好了','Ready')}</b>
     <span>{active?active.host||active.other||'…':key==='long'?'这里我还没说完，请让我补充两句。':sample?.caption??(short?name(key):file?.name)}</span>
     {active&&active.other&&active.host&&<span>{active.other}</span>}
   </div>
   <div className="av-dialogue-row">
     <button type="button" className="av-primary" disabled={!running&&key==='file'&&!file} onClick={()=>running?stop():play()}>
       {running?t('结束本轮','Stop'):key==='mic'?t('开麦试说','Start microphone'):short?t('播放这一句','Play line'):t('播放对话','Play dialogue')}</button>
     {short?<button type="button" disabled={running} onClick={()=>play(key,0,true)}>{key==='line'?t('四种连播','All moods'):t('两句连播','Both lines')}</button>:
      <button type="button" disabled={!active||!active.canYield} onClick={()=>run.current?.yieldNow()}>{t('让她停下','Yield')}</button>}
   </div>
   {progress&&<progress value={progress.at} max={progress.total}/>}
   {!running&&progress?.resume!==undefined&&<div className="av-dialogue-row">
     <button type="button" onClick={()=>play('resume',progress.resume)}>{t('从这句重说','Resume sentence')}</button>
     {progress.answer&&<button type="button" onClick={()=>play('alt')}>{t('预设回答','Recorded reply')}</button>}
   </div>}
   {wav&&<><button type="button" aria-pressed={through&&options.through} disabled={!through} onClick={()=>update({through:!options.through})}>{t('听到句尾','Listen to the end')}</button>
     <small>{t('对方仍在说话时保持倾听。切换只改变动作，不重播声音。','Hold the listening pose while speech continues. Switch without restarting audio.')}</small></>}
   <label>{t('神态','Mood')}<select value={options.kind} onChange={e=>update({kind:e.target.value as Settings['kind']})}>
     {[...moods,'neutral'].map(option)}</select></label>
   {short?<><label>{t('表演强度','Intensity')}<input type="range" min={0} max={100} value={options.level*100} onChange={e=>update({level:+e.target.value/100})}/></label>
     {key!=='line'&&<label>{t('首字口型','First sound')}<select value={key==='en'&&options.shape==='round'?'tuned':options.shape} onChange={e=>update({shape:e.target.value as Settings['shape']})}>
       {['raw','tuned'].map(option)}{key==='a'&&<option value="round">{t('开元音','Open vowel')}</option>}</select></label>}
   </>:<>
     <label>{t('打断方式','Interruption')}<select value={mode} onChange={e=>{stop();setMode(e.target.value as Mode)}}>{['normal','classic','quick','gaze'].map(option)}</select></label>
     <label>{t('说话节奏','Pacing')}<select value={options.pace} onChange={e=>update({pace:e.target.value as Settings['pace']})}>{['accent','reply','phrase','fixed'].map(option)}</select></label>
     <label>{t('口型','Lips')}<select value={options.contact} onChange={e=>update({contact:e.target.value as Settings['contact']})}>{['round','closed','plain'].map(option)}</select></label>
     <div className="av-dialogue-switches">
       {checkbox(t('停顿合唇','Seal pauses'),options.seal,()=>update({seal:!options.seal}))}
       {['眨眼','视线','微前倾'].map((label,i)=><span key={label}>{checkbox(t(label,['Blink','Gaze','Lean'][i]),!!(options.mask&(1<<i)),()=>update({mask:options.mask^(1<<i)}),mode==='gaze')}</span>)}
       {checkbox(t('稳住目光','Hold gaze'),options.steady,()=>update({steady:!options.steady}),!canListen||!(options.mask&2))}
       {checkbox(t('头肩跟随','Head & shoulders'),options.follow,()=>update({follow:!options.follow}),!canListen||!options.steady||!(options.mask&2))}
     </div>
   </>}
   <details open={short||undefined}><summary>{t('口型定格','Mouth study')}</summary>
     <input type="range" aria-label={t('定格位置','Frame time')} min={0} max={short?lineTiming.duration:6.9} step={.005} value={position} onChange={e=>void freeze(+e.target.value)}/>
     <div className="av-dialogue-row">{(short?[.58,.95,1.4]:[.733,2.605,2.67,3.445,3.542,6.685]).map((pos,i)=>
       <button key={pos} type="button" onClick={()=>void freeze(pos)}>{(short?[t('首字','First'),t('停顿','Pause'),'我在']:['周末，','湖','边','步','步，','坐坐。'])[i]}</button>)}</div>
   </details>
   <details><summary>{t('声音与说明','Sources & notes')}</summary>
     <p>{t('小暖朗读预录台词。样例和导入录音先在本机分析，不识别句意。单字命令可能只让她放轻声音。','Recorded dialogue, with on-device speech detection rather than language understanding. Short commands may only lower the volume.')}</p>
     <pre>{credits}{'\n'}Silero VAD 6.3 · https://github.com/snakers4/silero-vad/releases/tag/v6.3{'\n'}{license}</pre>
   </details>
 </section>;
}
