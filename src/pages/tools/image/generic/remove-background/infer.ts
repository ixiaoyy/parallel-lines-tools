import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasmUrl from '@avatar-ort-wasm?url';
import wasmModuleUrl from '@avatar-ort-module?url';
import lock from '../../../../../../scripts/cutout-model-lock.json';

declare const __CUTOUT_MODEL_URL__: string;
const side=1024;
const pixels=side*side;
env.wasm.numThreads=1;
env.wasm.wasmPaths = {
  mjs: new URL(import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs' : wasmModuleUrl,self.location.origin).href,
  wasm: new URL(import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm' : wasmUrl,self.location.origin).href
};

/** 单次 CPU Worker 推理。输入形状及归一化对应所锁 IS-Net 权重，仅访问本站模型和运行文件。 */
export async function automatic(data: Uint8ClampedArray,width:number,height:number, progress: (stage:'model'|'inference')=>void) {
  if(!__CUTOUT_MODEL_URL__ || typeof OffscreenCanvas==='undefined') throw new Error('unavailable');
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data),width,height),0,0);
  const edge=new OffscreenCanvas(side,side);
  const fit=edge.getContext('2d',{willReadFrequently:true})!;
  fit.fillStyle='#fff';
  fit.fillRect(0,0,side,side);
  fit.drawImage(canvas,0,0,side,side);
  const rgba=fit.getImageData(0,0,side,side).data;
  const sample=new Float32Array(pixels*3);
  for(let i=0;i<pixels;i++) for(let c=0;c<3;c++) sample[c*pixels+i]=(rgba[i*4+c]-128)/256;

  progress('model');
  const asset=new URL(__CUTOUT_MODEL_URL__,self.location.origin);
  if(asset.origin!==self.location.origin) throw new Error('unavailable');
  const response=await fetch(asset,{redirect:'error',credentials:'omit'});
  if(!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error('unavailable');
  const weight=await response.arrayBuffer();
  if(weight.byteLength!==lock.bytes) throw new Error('unavailable');
  progress('inference');
  const session=await InferenceSession.create(weight,{executionProviders:['wasm']});
  const tensor=new Tensor('float32',sample,[1,3,side,side]);
  try{
    const results=await session.run({input:tensor},['output']);
    const output=results.output;
    if(output?.type!=='float32'||output.data.length!==pixels) throw new Error('inference');
    const matte=fit.createImageData(side,side);
    for(let i=0;i<pixels;i++){
      const n=output.data[i];
      if(!Number.isFinite(n))throw new Error('inference');
      matte.data[4*i]=matte.data[4*i+1]=matte.data[4*i+2]=255;
      matte.data[4*i+3]=Math.round(Math.max(0,Math.min(1,n))*255);
    }
    output.dispose();
    fit.putImageData(matte,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.drawImage(edge,0,0,width,height);
    const out=ctx.getImageData(0,0,width,height).data;
    return Uint8ClampedArray.from({length:width*height},(_,i)=>out[4*i+3]);
  } finally {
    tensor.dispose();
    await session.release();
  }
}
