export type Mode='normal'|'classic'|'quick'|'gaze';
export type Cue={type:'look'|'duck'|'restore'|'stop';t:number};
export type Span={at:number;last:number};

/** 只读单声道 16 位 PCM，跳过未使用的扩展块和填充字节。 */
export function readWav(bytes: Uint8Array): {pcm: Int16Array; sr: number}{
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const str=(i:number)=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(bytes.length<44||str(0)!=='RIFF'||str(8)!=='WAVE')throw Error('请使用未压缩的 WAV 文件。');
  let sr;
  for(let i=12;i+8<=bytes.length;){
    const k=str(i),n=v.getUint32(i+4,true),a=i+8;
    if(a+n>bytes.length)throw Error('WAV 数据不完整。');
    if(k==='fmt '){
      if(n<16||v.getUint16(a,true)!==1||v.getUint16(a+2,true)!==1||v.getUint16(a+14,true)!==16) throw Error('请选单声道 16 位 PCM WAV。');
      sr=v.getUint32(a+4,true);
    }
    if(k==='data'&&sr){
      if(n%2 || n<2 || sr<8000||sr>96000)throw Error('采样率需在 8–96 kHz，且录音不可为空。');
      return {sr,pcm:new Int16Array(bytes.buffer.slice(bytes.byteOffset+a,bytes.byteOffset+a+n))};
    }
    i=a+n+(n%2);
  }
  throw Error('没有找到音轨。');
}
// 流式重采样：对原始输入做限带多相 FIR，滤波中心向前移半窗；不读取当前位置以后的样本，不倒扣群延迟。
export function resample(pcm: Int16Array, sr: number){
  if(sr===16000)return pcm;
  const output=new Int16Array(Math.floor(pcm.length*16000/sr)), filters=new Map<number,Float64Array>();
  const radius=Math.max(20,Math.ceil(18*sr/16000)),cutoff=.94*Math.min(1,16000/sr);
  for(let i=0;i<output.length;i++){
    const end=Math.floor(i*sr/16000),phase=(i*sr)%16000;
    let coeffs=filters.get(phase);
    if(!coeffs){
      coeffs=new Float64Array(radius*2+1);let sum=0;
      for(let k=0;k<coeffs.length;k++){
        const x=k-radius+phase/16000,u=Math.PI*x*cutoff;
        const b=.42+.5*Math.cos(Math.PI*x/radius)+.08*Math.cos(2*Math.PI*x/radius);
        coeffs[k]=(u===0?1:Math.sin(u)/u)*b; sum+=coeffs[k];
      }
      for(let k=0;k<coeffs.length;k++)coeffs[k]/=sum;
      filters.set(phase,coeffs);
    }
    let total=0;for(let k=0;k<=Math.min(end,coeffs.length-1);k++)total+=pcm[end-k]*coeffs[k];
    output[i]=Math.max(-32768,Math.min(32767,Math.round(total)));
  }
  return output;
}

class LookOnset {
  readonly h: {p:number; hi:number; spread:number; power:Float64Array; bed:number[];
    airy:boolean; burst:boolean; ring:boolean}[]=[];
  private lastShape?: Float32Array;
  private n=0;
  whisper=false;
  // 以八段频谱描述当前音节，避免把一次清脆的琴音误当成耳语。
  private bands(pcm: Int16Array){
    const r=new Float64Array(512),j=new Float64Array(512);
    let pos=0;
    for(let i=0;i<512;i++){
      r[pos]=pcm[i]*(.5-.5*Math.cos(i*Math.PI*2/511));
      let k=256;while(k && (pos & k)){pos^=k;k>>=1;}pos|=k;
    }
    for(let len=2;len<=512;len*=2){
      const half=len/2;
      for(let k=0;k<half;k++){
        const cs=Math.cos(Math.PI*k/half),sn=-Math.sin(Math.PI*k/half);
        for(let a=k;a<512;a+=len){
          const b=a+half, re=r[b]*cs-j[b]*sn,im=r[b]*sn+j[b]*cs;
          r[b]=r[a]-re;j[b]=j[a]-im;r[a]+=re;j[a]+=im;
        }
      }
    }
    const ends=[8,16,32,64,96,128,192,244],power=new Float64Array(8);
    let band=0,all=0,top=0,topSq=0;
    const bins=new Float64Array(244);
    for(let i=1;i<244;i++){
      if(i===ends[band])band++;
      const v=r[i]**2+j[i]**2;
      bins[i]=v;power[band]+=v;all+=v;
      if(i>=60&&i<235){top+=v;topSq+=v*v;}
    }
    // 连续相近的窄带谱形更像持音，不能只凭起音瞬间的突变就认作开口。
    const shape=new Float32Array(244);
    let similarity=0,peak=0;
    for(let i=1;i<243;i++){
      shape[i]=Math.sqrt(bins[i]/(all+1));
      if(this.lastShape)similarity+=shape[i]*this.lastShape[i];
      peak=Math.max(peak,(bins[i-1]+bins[i]+bins[i+1])/(all+1));
    }
    this.lastShape=shape;
    // 取子带中位数，以免把一个很强的窄带谱峰解释为整片频带的增强。
    const bed=[4,5,6,7].map(b=>{
      const values=bins.subarray(ends[b-1],ends[b]).sort();
      return values[Math.floor(values.length/2)];
    });
    return {power,bed,hi:top/(all+1),spread:top*top/(topSq+1),ring:peak>.4&&similarity>.95};
  }
  // 输入一窗原始采样和同窗的语音概率，命中后由调用方暂停送入新窗。
  push(p:number,frame:Int16Array):boolean{
    ++this.n;
    const {hi,spread,power,bed,ring}=this.bands(frame);
    const h=this.h, prev=h[h.length-1], prev2=h[h.length-2];
    // 近三帧不并入背景。比较新增的宽带辅音与过去约 0.8 秒，只有单个尖峰时不走轻声路径。
    let changes=0,burst=false;
    if(h.length>=10){
      for(let i=3;i<power.length;i++){
        let floor=0;for(let a=0;a<h.length-3;a++)floor+=h[a].power[i];
        if(power[i]>5*(floor/(h.length-3)+512*512))changes++;
      }
      for(let i=0;i<bed.length;i++){
        let floor=0;for(let a=0;a<h.length-3;a++)floor+=h[a].bed[i];
        if(bed[i]>10*(floor/(h.length-3)+512*512))burst=true;
      }
    }
    const airy=changes>=3&&hi>.025&&spread>10;
    const now={p,hi,spread,power,bed,airy,burst,ring}; h.push(now);if(h.length>28)h.shift();
    if(prev){
      // 允许清楚的语音迅速通过；单个乐音的持续段与整片高频摩擦声不让弱证据触发。
      if(ring || (prev.ring && p<.9) || (Math.min(hi,prev.hi)>.55 && p<.9 && !airy))return false;
      // 强证据不再多等四帧；低分必须有当前音节的连续变化，而非提升整轨音量。
      const strong=p>=.9&&prev.p>=.40;
      // 开头还没形成背景基准时，不把中等分数的一次起音当作人声。强证据仍可在第二窗就触发。
      const normal=this.n>10 && p>=.58 && prev.p>=.5 && Math.max(hi,prev.hi)>.012 && Math.max(spread,prev.spread)>9;
      const whisper=(airy && prev.airy || prev.airy && prev2?.airy) && Math.max(p,prev.p)>=.30 && Math.min(p,prev.p)>=.17;
      // 伴奏压住音量时：仅在新增的高频非窄带能量与三个连续概率窗都支持时接受。
      // 伴奏尾音的新瞬态不得借用已在衰减的旧分数；先到的瞬态允许留两帧确认。
      const masked=prev2 && ((burst&&p>=prev.p)||prev.burst||prev2.burst) && Math.min(p,prev.p,prev2.p)>=.30 && Math.max(p,prev.p,prev2.p)>=.5;
      if(strong||normal||whisper||masked){
        this.whisper=!strong&&!normal&&!!whisper;return true;
      }
    }
    return false;
  }
}

// 每个声源与模式单独持有判定状态。只使用对方声轨，不参考台词、口型或小暖的声音。
export class ListenDuringSpeech {
  private eye=new LookOnset();
  private pending=false;
  private index=0;
  private history:number[]=[];
  private gap=0;
  private softUntil=0;
  private continuing=false;
  readonly events:Cue[]=[];
  stopped=false;
  constructor(private readonly mode:Mode){}
  private emit(type:Cue['type'],t:number){this.events.push({type,t});}
  // 每次消耗一个完整 512 样本的 16 kHz 单声道块，时刻取窗末。返回本次发生的状态变化。
  feed(probability:number,pcm:Int16Array){
    const t=(++this.index)*.032;
    if(this.stopped)return [];
    const n=this.events.length;
    if(!this.pending && this.eye.push(probability,pcm)){
      this.pending=true;this.gap=0;this.history=[];
      // 只记轻声候选的有效期，不带入旧分数。960 ms 内再次出现宽带起音，才检查是否仍在讲话。
      this.continuing=this.mode==='normal'&&this.index<=this.softUntil&&
        this.eye.h.slice(-3).some(f=>f.airy&&f.burst&&!f.ring);
      this.softUntil=this.eye.whisper?this.index+30:0;
      this.emit('look',t);
      if(this.mode!=='gaze')this.emit('duck',t);
      if(this.mode==='gaze')this.stopped=true;
    }
    if(!this.pending||this.stopped)return this.events.slice(n);
    // 不能把静音处模型分数的拖尾算作对方在继续说。保留句内很短的换气和轻音。
    let sum=0;for(const v of pcm)sum+=v*v;
    const audible=sum/pcm.length>32**2;
    const score=audible?probability:0;
    this.history.push(score);
    this.gap=score<.35?this.gap+1:0;
    const sustained=score>=.58&&this.history.filter(p=>p>=.58).length>=12;
    // 第二次仍至少听满 12 窗；最近 12 窗要有 10 窗持续、其中 5 窗强证据，且当前确有声音。
    // 不改变第一次回视，短附和、单次弱触发仍按原判据恢复音量。
    let softSpeech=false;
    if(this.continuing&&this.history.length>=12&&score>=.35){
      const recent=this.history.slice(-12);
      softSpeech=recent.filter(p=>p>=.35).length>=10&&recent.filter(p=>p>=.58).length>=5;
    }
    if(this.mode==='quick'||sustained||softSpeech){
      this.emit('stop',t);this.stopped=true;
    }else if(this.gap>=4||this.history.length===16){
      this.emit('restore',t);this.pending=false;this.eye=new LookOnset();
    }
    return this.events.slice(n);
  }
}
// 文件和样例只推理一次。四种方式使用同一份 16 kHz 波形和逐窗分数，互不共享让话状态。
export function compareEvents(samples:Int16Array,probs:number[]){
  const result:Record<Mode,Cue[]>={normal:[],classic:[],quick:[],gaze:[]};
  for(const mode of Object.keys(result) as Mode[]){
    const gate=new ListenDuringSpeech(mode);
    for(let i=0;i<probs.length&&!gate.stopped;i++)gate.feed(probs[i],samples.subarray(i*512,i*512+512));
    result[mode]=gate.events;
  }
  return result;
}
// 只给导入的 WAV 标记持续人声。at 是第 4 个连续强语音窗的末端，last 是最近有声窗的末端；
// offset 仅将原声秒数换算到播放时钟。给低电平的静音拖尾和短词缝留出不同的处理。
export function speechSpans(samples:Int16Array,probs:number[],offset:number){
  const spans:Span[]=[];
  let part:Span|null=null,strong=0,quiet=0;
  for(let i=0;i<probs.length;i++){
    let sum=0;
    for(let j=i*512;j<(i+1)*512;j++)sum+=samples[j]**2;
    const p=sum/512>32**2?probs[i]:0,time=offset+(i+1)*.032;
    if(part){
      if(p>=.35){part.last=time;quiet=0}
      else if(++quiet>=4){part=null;quiet=0}
    }else{
      strong=p>=.58?strong+1:0;
      if(strong===4){part={at:time,last:time};spans.push(part);strong=0}
    }
  }
  return spans;
}
