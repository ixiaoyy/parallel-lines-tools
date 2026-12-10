export type StageBackground = 'studio' | 'clear' | 'green';
export type StageFormat = 'webm' | 'gif';
export const CLIP_SECONDS = 3;

export class StageMediaError extends Error {}

/** 将舞台逐帧录成固定长度的本地 WebM 或循环 GIF。传入帧必须和 WebGL 绘制同一帧。 */
export async function openStageRecording(source:HTMLCanvasElement, format:StageFormat, background:StageBackground, signal:AbortSignal){
  const gif=format==='gif'?await import('omggif'):null;
  signal.throwIfAborted();
  const transparent=background==='clear';
  const mime=format==='webm'&&typeof MediaRecorder!=='undefined'
    ? (transparent?['video/webm;codecs=vp9']:['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'])
      .find(type=>MediaRecorder.isTypeSupported(type)):null;
  if(format==='webm'&&(!mime||!HTMLCanvasElement.prototype.captureStream))throw new StageMediaError(transparent?'alpha-unsupported':'unsupported');
  const surface=document.createElement('canvas');
  const scale=Math.min(1,(gif?400:720)/Math.max(source.width,source.height));
  surface.width=Math.max(2,Math.round(source.width*scale/2)*2);
  surface.height=Math.max(2,Math.round(source.height*scale/2)*2);
  const {width,height}=surface;
  const ctx=surface.getContext('2d',{willReadFrequently:!!gif});
  if(!ctx)throw new StageMediaError('unavailable');
  const rate=gif?10:30, frameLimit=CLIP_SECONDS*rate;
  const colors=Array.from({length:256},(_,i)=>
    Math.round((i>>5)*255/7)*65536+Math.round(((i>>2)&7)*255/7)*256+(i&3)*85);
  // 透明 GIF 的 0 号索引留给透明；用更接近黑色的 #240000 色格承载不透明黑色，保留深蓝。
  const opaqueBlackIndex=0x20;
  if(gif&&transparent)colors[opaqueBlackIndex]=0x000000;
  const buffer=gif?new Uint8Array(width*height*frameLimit*2+4096):null;
  const writer=gif&&buffer?new gif.GifWriter(buffer,width,height,{loop:0,palette:colors}):null;
  const indexed=writer?new Array<number>(width*height):null;
  const stream=mime?surface.captureStream(rate):null;
  let recorder:MediaRecorder|null=null;
  try{if(stream&&mime)recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2_000_000});}
  catch(error){stream?.getTracks().forEach(track=>track.stop());throw error;}
  const chunks:Blob[]=[];
  let start:number|null=null, count=0, finished=false, settled=false;
  let resolve!:(blob:Blob)=>void, reject!:(reason:unknown)=>void;
  const result=new Promise<Blob>((ok,fail)=>{resolve=ok;reject=fail;});
  const cleanup=()=>{
    window.clearTimeout(deadline);
    signal.removeEventListener('abort',abort);
    stream?.getTracks().forEach(track=>track.stop());
  };
  function abort(){
    if(settled)return;
    settled=true;finished=true;
    if(recorder?.state==='recording')recorder.stop();
    cleanup();reject(signal.aborted?signal.reason:new StageMediaError('timeout'));
  }
  function complete(blob:Blob){
    if(settled)return;
    settled=true;cleanup();
    if(blob.size)resolve(blob);else reject(new StageMediaError('empty'));
  }
  const deadline=window.setTimeout(abort,8500);
  signal.addEventListener('abort',abort,{once:true});
  if(recorder){
    recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
    recorder.onerror=abort;
    recorder.onstop=()=>complete(new Blob(chunks,{type:'video/webm'}));
  }
  function appendGifFrame(){
    if(!writer||!indexed)return;
    writer.addFrame(0,0,width,height,indexed,{delay:Math.round(100/rate),...(transparent?{transparent:0,disposal:2}:{})});
    count++;
  }
  function frame(time:number){
    if(finished||signal.aborted||document.hidden)return;
    const elapsed=start===null?0:time-start;
    if(count>0&&elapsed>=CLIP_SECONDS*1000){
      finished=true;
      if(recorder?.state==='recording')recorder.stop();
      else if(writer&&buffer){
        while(count<frameLimit)appendGifFrame();
        complete(new Blob([buffer.subarray(0,writer.end())],{type:'image/gif'}));
      }
      return;
    }
    if(count>=frameLimit||elapsed+1<count*1000/rate)return;
    try{
      ctx!.clearRect(0,0,width,height);
      // 棋盘格只作预览：GIF 写透明索引，WebM 透明录制用 VP9。
      if(!transparent){
        ctx!.fillStyle=background==='green'?'#00ff00':'#252035';
        ctx!.fillRect(0,0,width,height);
      }
      ctx!.drawImage(source,0,0,width,height);
      if(writer&&indexed){
        // 跳帧用上一帧补齐时长，避免慢设备生成被加速的 GIF。
        while(count>0&&count<Math.floor(elapsed*rate/1000))appendGifFrame();
        const rgba=ctx!.getImageData(0,0,width,height).data;
        for(let i=0,j=0;i<rgba.length;i+=4,j++){
          const color=(rgba[i]&224)|((rgba[i+1]&224)>>3)|(rgba[i+2]>>6);
          indexed[j]=transparent?(rgba[i+3]<100?0:color||opaqueBlackIndex):color;
        }
        appendGifFrame();
      }else count++;
      if(start===null){start=time;recorder?.start();}
    }catch(error){
      if(recorder?.state==='recording')recorder.stop();
      settled=true;finished=true;cleanup();reject(error);
    }
  }
  return {frame,result};
}

/** 读取本地麦克风音量，不连接扬声器，不保存或传输音频；退出时停止轨道。 */
export async function openStageMicrophone(signal:AbortSignal){
  if(!navigator.mediaDevices?.getUserMedia||typeof AudioContext==='undefined')throw new StageMediaError('unsupported');
  const audio=new AudioContext();
  let stream:MediaStream|undefined;
  const stop=()=>{
    stream?.getTracks().forEach(track=>track.stop());
    if(audio.state!=='closed')void audio.close().catch(()=>undefined);
  };
  signal.addEventListener('abort',stop,{once:true});
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    signal.throwIfAborted();
    await audio.resume();
    signal.throwIfAborted();
    const analyser=audio.createAnalyser();
    analyser.fftSize=1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples=new Float32Array(analyser.fftSize);
    let level=0;
    return ()=>{
      analyser.getFloatTimeDomainData(samples);
      let energy=0;
      for(const sample of samples)energy+=sample*sample;
      const target=Math.max(0,Math.min(1,(Math.sqrt(energy/samples.length)-.025)*9));
      level+=(target-level)*(target>level?.42:.18);
      return level;
    };
  }catch(error){signal.removeEventListener('abort',stop);stop();throw error;}
}
