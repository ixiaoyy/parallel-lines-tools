import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm';
import wasmUrl from '@avatar-ort-wasm?url';
import wasmModuleUrl from '@avatar-ort-module?url';
import modelUrl from './silero_vad.onnx?url';
import {compareEvents,ListenDuringSpeech,readWav,resample,speechSpans,type Mode} from './speech';

type Input =
  | {action:'init'}
  | {action:'file';bytes:ArrayBuffer}
  | {action:'begin';id:number;mode:Mode}
  | {action:'frame';id:number;pcm:Int16Array;seq:number;at:number};

// 使用工具箱单图识别已有的本地 WASM 组件，文件和现场采样都不发送到服务端。
env.wasm.numThreads=1;
env.wasm.proxy=false;
env.wasm.wasmPaths={
  mjs:new URL(import.meta.env.DEV?'/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs':wasmModuleUrl,self.location.origin).href,
  wasm:new URL(import.meta.env.DEV?'/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm':wasmUrl,self.location.origin).href
};
let model:InferenceSession;
let stream:{id:number;gate:ListenDuringSpeech;score:(frame:Int16Array)=>Promise<number>} | undefined;

// 每条录音或实时流从空状态开始。每次输入 512 个 16 kHz 样本，保留前窗最后 64 个样本。
function scorer(){
  const sr=new Tensor('int64',BigInt64Array.of(16000n),[]);
  const memory=new Float32Array(576);
  let state:Tensor=new Tensor('float32',new Float32Array(256),[2,1,128]);
  return async (frame:Int16Array)=>{
    memory.copyWithin(0,512,576);
    for(let i=0;i<512;i++)memory[i+64]=frame[i]/32768;
    const result=await model.run({input:new Tensor('float32',memory,[1,576]),state,sr});
    state=result.stateN;
    const p=Number(result.output.data[0]);
    if(!Number.isFinite(p)||p<0||p>1)throw Error('语音检测结果无效。');
    return p;
  };
}

// 保留文件原有静音。播放器的等待时间只用于最后换算时刻，不改变检测分窗。
async function analyzeFile(bytes:ArrayBuffer){
  const {pcm,sr}=readWav(new Uint8Array(bytes));
  if(pcm.length<sr*.1||pcm.length>sr*8)throw Error('请选择 0.1–8 秒的单声道录音。');
  const offset=1.5,audio=resample(pcm,sr),score=scorer(),probs:number[]=[];
  for(let i=0;i+512<=audio.length;i+=512)probs.push(await score(audio.subarray(i,i+512)));
  // 打断仅用主句发声结束前到达的完整窗，后面的分数仅供持续倾听动作使用。
  const events=compareEvents(audio,probs.slice(0,Math.floor(16000*(6.685-offset)/512)));
  const spans=speechSpans(audio,probs,offset);
  for(const list of Object.values(events))for(const event of list)event.t+=offset;
  const output=new Int16Array(16000*offset+audio.length);
  output.set(audio,16000*offset);
  self.postMessage({file:true,events,spans,pcm:output},{transfer:[output.buffer]});
}

// 每轮实时输入独立计时；丢弃旧轮次或已完成让话的剩余采样。
async function handle(m:Input){
  switch(m.action){
    case 'init':
      model=await InferenceSession.create(modelUrl,{executionProviders:['wasm']});
      self.postMessage({ready:true});
      return;
    case 'file':
      return analyzeFile(m.bytes);
    case 'begin':
      stream={id:m.id,gate:new ListenDuringSpeech(m.mode),score:scorer()};
      self.postMessage({began:true,id:m.id});
      return;
    case 'frame': {
      if(!stream||m.id!==stream.id||stream.gate.stopped)return;
      const {gate,score}=stream;
      const changes=gate.feed(await score(m.pcm),m.pcm);
      self.postMessage({id:m.id,seq:m.seq,at:m.at,changes,done:gate.stopped});
    }
  }
}

// 串行更新模型递归状态，失败后通知页面终止本轮。
let queue=Promise.resolve();
self.onmessage=(e:MessageEvent<Input>)=>{
  queue=queue.then(()=>handle(e.data)).catch((err:unknown)=>{
    self.postMessage({error:err instanceof Error?err.message:String(err)});
  });
};
