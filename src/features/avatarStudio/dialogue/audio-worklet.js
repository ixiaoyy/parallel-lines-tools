// 16 kHz 工作线程：只保留当前 32 ms 采样窗。输出保持全零，不向用户回放麦克风。
class GuestFrames extends AudioWorkletProcessor{
 constructor(options){
  super();this.a=new Int16Array(512);this.n=0;this.seq=0;this.begin=options.processorOptions.begin;
 }
 process(inputs,outputs){
   const input=inputs[0]?.[0];if(!input)return true;
   for(let i=0;i<input.length;i++){
     if(currentFrame+i<this.begin)continue;
     this.a[this.n++]=Math.round(32767*Math.max(-1,Math.min(1,input[i])));
     if(this.n===512){
      this.port.postMessage({pcm:this.a,seq:++this.seq,at:(currentFrame+i+1-this.begin)/sampleRate},[this.a.buffer]);
      this.a=new Int16Array(512);this.n=0;
     }
   }
   return true;
 }
}
registerProcessor('guest-frames',GuestFrames);
