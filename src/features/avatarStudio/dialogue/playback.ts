import { analyzeFile, listen, type Guest } from './guest';
import { readWav, type Mode, type Cue } from './speech';
import { samples, speech, longUrl } from './media';
import { createPerformance, createLine, cuePlan, mouthCurve, initialLead, lineTiming, replyDuration, type Options } from './performance';

export const moods=['happy','care','unsure','low'] as const;
export type Settings=Omit<Options,'duration'|'spans'> & {level:number;shape:'raw'|'tuned'|'round'};
export type Progress={at:number;total:number;host:string;other:string;state:string;canYield:boolean;resume?:number;answer?:boolean};
export type Track=keyof typeof speech;
type Sound={pcm:Int16Array;sr:number};
export type StageFrame=()=>Record<string,number>;
type Request={
 key:string;mode:Mode;file?:File;offset:number;series:boolean;
 settings:()=>Settings;progress:(p:Progress)=>void;done:()=>void;fail:(reason:unknown)=>void;
};
const lines=new Map<Track,Sound & {mouth:number[]}>();

// 内置录音均为同站指纹资源，只在所选场景需要时取回。导入的内容不进缓存。
async function bytes(url:string,signal:AbortSignal){
 const res=await fetch(url,{signal,credentials:'omit'});
 if(!res.ok)throw Error('无法读取文件。');
 return res.arrayBuffer();
}
export async function clip(key:Track,signal:AbortSignal){
 let sound=lines.get(key);
 if(!sound){
   const src=readWav(new Uint8Array(await bytes(speech[key].url,signal)));
   sound={...src,mouth:mouthCurve(src.pcm,src.sr)};
   lines.set(key,sound);
 }
 return {...sound,...speech[key],key};
}

// 一轮只有一个播放时钟。终止时中止分析和授权、释放音源；迟到的回调不能覆盖下一轮。
export class Playback {
 private readonly controller=new AbortController();
 private readonly ctx=new AudioContext({sampleRate:16000,latencyHint:'interactive'});
 private deadline=0;
 private raf=0;
 private reader?:Awaited<ReturnType<typeof listen>>;
 private req:Request;
 frame:StageFrame=()=>({});
 yieldNow=()=>{};
 constructor(req:Request){this.req=req}
 private get signal(){return this.controller.signal}
 private arm(ms:number){
   clearTimeout(this.deadline);
   this.deadline=window.setTimeout(()=>this.fail(Error('等待超时。已取消本次请求。')),ms);
 }
 private fail=(reason:unknown)=>{if(!this.signal.aborted)this.req.fail(reason)};
 close(){
   if(this.signal.aborted)return;
   this.controller.abort();clearTimeout(this.deadline);cancelAnimationFrame(this.raf);
   this.reader?.stop();void this.ctx.close().catch(e=>console.warn('avatar audio close',e));
 }
 private source(src:Sound,volume:number){
   const ctx=this.ctx,b=ctx.createBuffer(1,src.pcm.length,src.sr),f=b.getChannelData(0);
   for(let i=0;i<f.length;i++)f[i]=src.pcm[i]/32768;
   const node=ctx.createBufferSource(),gain=ctx.createGain();
   node.buffer=b;gain.gain.value=volume;node.connect(gain);gain.connect(ctx.destination);
   return {node,gain};
 }
 private animate(draw:()=>boolean){
   const tick=()=>{
     if(this.signal.aborted)return;
     try{
       if(draw())this.raf=requestAnimationFrame(tick);
       else this.req.done();
     }catch(e){this.fail(e)}
   };
   tick();
 }
 async start(){
   const {key}=this.req;
   this.arm(35000);
   try{
     await this.ctx.resume();if(this.signal.aborted)return;
     if(key==='line'||key==='en'||key==='a')await this.playLines(key);
     else await this.dialogue();
   }catch(e){this.fail(e)}
 }
 // 同声四演和首字对照共享时钟；开合跟随原 WAV，改变强度不改音量。
 private async playLines(key:'line'|'en'|'a'){
   const {series,settings,progress}=this.req,initial=key!=='line';
   const keys:Track[]=!series?[key]:initial?['en','a']:moods.map(()=>'line');
   const clips=await Promise.all(keys.map(k=>clip(k,this.signal)));
   if(this.signal.aborted)return;
   const frames=clips.map(c=>createLine(c,initial)),start=this.ctx.currentTime+.065;
   const part=lineTiming.duration,total=part*keys.length;
   clips.forEach((c,i)=>this.source(c,1).node.start(start+i*part+(initial?initialLead:lineTiming.lead)));
   this.arm(total*1000+2500);
   const current=()=>Math.max(0,this.ctx.currentTime-start);
   this.frame=()=>{
     const now=current(),index=Math.min(keys.length-1,Math.floor(now/part)),opt=settings();
     return frames[index](now-index*part,series&&!initial?moods[index]:opt.kind,opt.level,
       keys[index]==='en'&&opt.shape==='round'?'tuned':opt.shape);
   };
   this.animate(()=>{
     const at=current(),i=Math.min(keys.length-1,Math.floor(at/part));
     progress({at,total,host:keys[i]==='line'?'我知道了。':keys[i]==='en'?'嗯，我在。':'啊，我在。',other:'',
       state:series&&!initial?moods[i]:'speaking',canYield:false});
     return at<total;
   });
 }
 private async dialogue(){
   const {key,file,mode,offset,settings,progress}=this.req;
   const preset=samples.find(p=>p.key===key),guestFile=key==='long'||key==='file';
   const voice=await clip(key==='alt'?'alt':'host',this.signal);
   let guest:Guest|undefined;
   if(preset)guest={pcm:new Int16Array(await bytes(preset.url,this.signal)),events:preset.events,spans:[]};
   if(guestFile){
     if(file&&file.size>2*1024*1024)throw Error('请选不超过 2 MiB 的单声道 16 位 WAV。');
     guest=await analyzeFile(file?await file.arrayBuffer():await bytes(longUrl,this.signal),this.signal);
   }
   if(this.signal.aborted)return;
   const end=voice.lines[voice.lines.length-1].end-offset;
   const otherEnd=(guest?.pcm.length??0)/16000;
   const main=this.source(voice,1),other=guest&&this.source({pcm:guest.pcm,sr:16000},preset?.room?1.6:key==='music'?.86:.82);
   const gain=main.gain.gain;gain.value=.69;
   const pose=createPerformance(voice,offset);
   let events:Cue[]=[],cut:number|null=null,manual=false,begin=0;
   let duration=Math.max(voice.pcm.length/voice.sr-offset,otherEnd);
   const current=()=>Math.max(0,this.ctx.currentTime-begin);

   // 仅给小暖压音。停声保留 55 ms 的淡出，嘴形在 75 ms 内收完；对方声音不中断。
   const apply=(ev:Cue)=>{
     if(cut!==null||ev.t>=end)return;
     events.push(ev);
     if(ev.type==='look')return;
     const ramp=cuePlan(events).values.gain.at(-1)!;
     const at=begin+ev.t;
     gain.cancelScheduledValues(at);gain.setValueAtTime(.69*ramp.start,at);
     gain.linearRampToValueAtTime(.69*ramp.target,at+ramp.len);
     if(ev.type==='stop'){
       cut=ev.t;main.node.stop(at+.055);
       const sustain=!manual&&mode!=='quick'&&events.some(e=>e.type==='look'&&ev.t-e.t>=.28);
       const last=preset?.lines[preset.lines.length-1];
       duration=Math.max(ev.t+(sustain?2.56:.75),(guestFile?otherEnd:last?.end??0)+.45);
     }
   };
   if(key==='mic'){
     this.reader=await listen(this.ctx,mode,this.signal,list=>list.forEach(apply),this.fail);
     if(this.signal.aborted){this.reader.stop();return}
   }
   begin=this.ctx.currentTime+.075;
   main.node.start(begin,offset);other?.node.start(begin);this.reader?.start(begin);
   guest?.events[mode].forEach(apply);
   this.arm((duration+replyDuration+2)*1000);
   this.yieldNow=()=>{
     const t=current();if(t>=end||(cut!==null&&t>=cut))return;
     events=events.filter(e=>e.t<t);cut=null;manual=true;
     apply({type:'stop',t});this.reader?.stop();
   };
   this.frame=()=>{
     const t=current(),opts=settings(),reduced=opts.mask===0||mode==='gaze';
     return pose(t,events.filter(e=>e.t<=t),manual,{...opts,duration,spans:guest?.spans??[],
       steady:opts.steady&&mode!=='quick'&&!reduced,kind:reduced?'neutral':opts.kind,mask:reduced?0:opts.mask});
   };
   this.animate(()=>{
     const at=current(),stopped=cut!==null&&at>=cut,opts=settings();
     if(stopped||at>=end){this.reader?.stop();this.reader=undefined}
     const arrived=events.filter(e=>e.t<=at),last=arrived[arrived.length-1];
     const wait=mode!=='gaze'&&opts.mask&&opts.kind!=='neutral'&&['reply','accent'].includes(opts.pace);
     const total=cut===null&&wait?Math.max(duration,end+replyDuration):duration;
     const line=voice.lines.find(l=>at+offset>=l.start&&at+offset<=l.end);
     const peer=preset?.lines.find(l=>at>=l.start&&at<=l.end);
     const resume=stopped&&voice.key==='host'?Math.max(0,([...voice.lines].reverse().find(l=>l.start<=offset+cut!)?.start??.14)-.08):undefined;
     progress({at,total,host:stopped?'':line?.text??'',other:peer?.text??'',
       state:stopped?'listen':at>=end?'rest':last?.type==='duck'?'duck':last?.type==='look'?'look':'speaking',
       canYield:!stopped&&at<end,resume,answer:stopped&&!manual&&(key==='change'||key==='later')});
     return at<total;
   });
 }
}
