import type { Cue, Mode, Span } from './speech';

export type Guest = { pcm:Int16Array; events:Record<Mode,Cue[]>; spans:Span[] };
type Listener = {start:(begin:number)=>void; stop:()=>void};
type Reply = {ready:true} | {error:string} | ({file:true}&Guest) |
  {began:true;id:number} | {changes:Cue[];seq:number;id:number;done:boolean};
type Packet = {pcm:Int16Array;seq:number;at:number};

// 仅在录音或麦克风入口创建本轮专用的 Worker；错误只回传原有音频提示。
function recognizer(receive:(message:Exclude<Reply,{error:string}>)=>void,fail:(error:Error)=>void){
  const worker=new Worker(new URL('./speech.worker.ts',import.meta.url),{type:'module'});
  worker.onerror=()=>fail(Error('本机识别组件没有启动，请用新版浏览器重新打开。'));
  worker.onmessage=({data}:MessageEvent<Reply>)=>{
    if('error' in data){
      fail(Error(/PCM|WAV|请选择/.test(data.error)?data.error:'声音分析失败，请换一段录音或刷新后重试。'));
      return;
    }
    receive(data);
  };
  worker.postMessage({action:'init'});
  return worker;
}

/** 把 WAV 字节移交检测线程，返回含 1.5 秒前导的对方音轨和同一时钟下的判定。 */
export function analyzeFile(bytes:ArrayBuffer,signal:AbortSignal):Promise<Guest>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return}
    if(bytes.byteLength>2*1024*1024){reject(Error('请选不超过 2 MiB 的单声道 16 位 WAV。'));return}
    const worker=recognizer(message=>{
      if('ready' in message)worker.postMessage({action:'file',bytes},[bytes]);
      else if('file' in message){
        close();
        resolve({pcm:message.pcm,events:message.events,spans:message.spans});
      }
    },fail);
    const timer=window.setTimeout(()=>fail(Error('处理时间过长，已取消本次分析。')),35000);
    function close(){
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      worker.terminate();
    }
    function fail(err:Error){close();reject(err)}
    function abort(){close();reject(signal.reason)}
    signal.addEventListener('abort',abort,{once:true});
  });
}

const worklets=new WeakMap<AudioContext,Promise<void>>();

// 同一个播放时钟只注册一次采样处理器；取消后立即重开也复用尚在加载的模块。
function loadWorklet(ctx:AudioContext){
  let loading=worklets.get(ctx);
  if(!loading){
    const url=new URL('./audio-worklet.js?no-inline',import.meta.url);
    loading=ctx.audioWorklet.addModule(url.href).catch((err:unknown)=>{
      worklets.delete(ctx);
      throw err;
    });
    worklets.set(ctx,loading);
  }
  return loading;
}

/** 由用户显式开麦后调用。准备好后将主音源的排期起点传给 start；不回放麦克风、不关闭共用时钟。 */
export function listen(ctx:AudioContext,mode:Mode,signal:AbortSignal,
  onEvents:(cues:Cue[])=>void,onError:(error:Error)=>void):Promise<Listener>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return}
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!ctx.audioWorklet){
      reject(Error('本页无法开启麦克风。请用新版桌面浏览器在本机打开，或选择导入 WAV。'));return;
    }
    if(ctx.sampleRate!==16000){reject(Error('此设备不支持 16 kHz 音频上下文，请改用录音。'));return}

    let stream:MediaStream|undefined,source:MediaStreamAudioSourceNode|undefined,node:AudioWorkletNode|undefined;
    let stopped=false,prepared=false,begin=0,last=0;
    // 每轮单独的 Worker 不跨轮复用，id 只在本线程内匹配 begin 和 frame。
    const id=1;
    const worker=recognizer(message=>{
      if(stopped)return;
      if('ready' in message){void requestStream();return}
      if('file' in message||message.id!==id)return;
      if('began' in message){
        prepared=true;resolve({start,stop});return;
      }
      last=message.seq;
      // 推理耗时不能回填成已经发生的动作。以收到判定时的播放位置驱动口型和音量。
      const t=Math.max(0,ctx.currentTime-begin);
      if(t>=6.685){stop();return}
      if(message.done)stop();
      if(message.changes.length)onEvents(message.changes.map(c=>({...c,t})));
    },fail);
    let timer=window.setTimeout(()=>fail(Error('等待超时。已取消本次请求，可以再试一次。')),35000);
    signal.addEventListener('abort',abort,{once:true});

    // 设备授权无法由脚本取消；授权返回时若已过期，立即释放刚拿到的所有轨道。
    async function requestStream(){
      try{await loadWorklet(ctx)}
      catch{fail(Error('浏览器未能启动本机采样。请改用导入 WAV 或内置样例。'));return}
      if(stopped)return;
      try{
        const mic=await navigator.mediaDevices.getUserMedia({video:false,audio:{
          channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true
        }});
        if(stopped){mic.getTracks().forEach(track=>track.stop());return}
        stream=mic;
        for(const track of mic.getTracks())track.onended=()=>fail(Error('麦克风已断开，本轮已结束。'));
        worker.postMessage({action:'begin',mode,id});
      }catch(err){
        fail(Error(err instanceof DOMException&&err.name==='NotAllowedError'?
          '未获麦克风授权。可重新允许，或改用样例、导入录音。':'没有可用的麦克风，或设备正在被占用。'));
      }
    }

    // 只从指定起点采样，限制未处理窗口数量。主句结束后不再等待或采集对方声音。
    function start(at:number){
      if(stopped||node||!stream)return;
      begin=at;
      clearTimeout(timer);
      timer=window.setTimeout(stop,Math.max(0,Math.ceil(1000*(begin+6.685-ctx.currentTime))));
      try{
        source=ctx.createMediaStreamSource(stream);
        node=new AudioWorkletNode(ctx,'guest-frames',{
          processorOptions:{begin:Math.round(begin*16000)},numberOfOutputs:1,outputChannelCount:[1]
        });
        node.onprocessorerror=()=>fail(Error('麦克风采样中断，请重新开麦。'));
        node.port.onmessage=({data}:MessageEvent<Packet>)=>{
          if(stopped)return;
          if(data.seq-last>18){fail(Error('本机运算跟不上声音，已关闭麦克风。可改用导入 WAV。'));return}
          worker.postMessage({action:'frame',id,...data},[data.pcm.buffer]);
        };
        source.connect(node);node.connect(ctx.destination);
      }catch{fail(Error('当前浏览器无法连接麦克风与音频处理器。'))}
    }

    // 结束、取消和失败共用一次释放；迟到的 worker 消息和设备回调不再影响下一轮。
    function stop(){
      if(stopped)return;
      stopped=true;clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      stream?.getTracks().forEach(track=>{track.onended=null;track.stop()});
      if(node){node.port.onmessage=null;node.port.close();node.disconnect()}
      source?.disconnect();
      worker.terminate();
    }
    function abort(){stop();if(!prepared)reject(signal.reason)}
    function fail(err:Error){
      if(stopped)return;
      stop();if(prepared)onError(err);else reject(err);
    }
  });
}
