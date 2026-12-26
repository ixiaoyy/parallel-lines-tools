/// <reference lib="webworker" />
import { edgeMask, type RGB } from './mask';

export type Request = {
  source: Uint8ClampedArray; width:number; height:number; mode:'auto'|'color'; color:RGB; tolerance:number
};
export type Result =
  | { type:'progress'; stage:'model'|'inference' }
  | { type:'success'; mask:Uint8ClampedArray }
  | { type:'failure'; issue:'unavailable'|'failed' };

self.onmessage = async ({data}:MessageEvent<Request>)=>{
  try{
    const {source,width,height,mode,color,tolerance}=data;
    const mask=mode==='color'?edgeMask(source,width,height,color,tolerance):
      await (await import('./infer')).automatic(source,width,height,stage=>self.postMessage({type:'progress',stage}));
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({type:'success',mask},[mask.buffer]);
  }catch(error){
    self.postMessage({type:'failure',issue:error instanceof Error && error.message==='unavailable'?'unavailable':'failed'});
  }
};
