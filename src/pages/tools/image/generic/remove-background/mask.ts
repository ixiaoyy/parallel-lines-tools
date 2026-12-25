export type RGB = readonly [number, number, number];
export const limitEdge = 2048;

/** 四边相连的相近色为背景；不删除被主体包围的同色块。mask 独立于源图自带透明度。 */
export function edgeMask(rgba: Uint8ClampedArray, width: number, height: number, color: RGB, tolerance: number) {
  const size = width * height;
  const mask = new Uint8ClampedArray(size).fill(255);
  const queue = new Uint32Array(size);
  const cutoff = tolerance * tolerance * 3;
  let head = 0, end = 0;
  function visit(p: number) {
    if (mask[p] === 0) return;
    const offset = p * 4;
    const r = rgba[offset] - color[0], g = rgba[offset+1] - color[1], b = rgba[offset+2] - color[2];
    if (rgba[offset+3] && r*r + g*g + b*b > cutoff) return;
    mask[p] = 0;
    queue[end++] = p;
  }
  for(let x=0;x<width;x++){visit(x);visit((height-1)*width+x);}
  for(let y=0;y<height;y++){visit(y*width);visit(y*width+width-1);}
  while(head<end){
    const at=queue[head++], x=at%width;
    if(x)visit(at-1);
    if(x+1<width)visit(at+1);
    if(at>=width)visit(at-width);
    if(at+width<size)visit(at+width);
  }
  return mask;
}

/** 不把原图中的透明像素恢复为不透明。 */
export function composite(source: Uint8ClampedArray, output: Uint8ClampedArray, mask: Uint8ClampedArray) {
  output.set(source);
  for(let i=0;i<mask.length;i++) output[4*i+3] = Math.round(source[4*i+3]*mask[i]/255);
}

/** 沿拖动路径填充笔触，坐标以成品像素计。 */
export function stroke(mask: Uint8ClampedArray,width:number,height:number,x0:number,y0:number,x1:number,y1:number,r:number,value:number) {
  const steps=Math.max(1,Math.ceil(Math.hypot(x1-x0,y1-y0)/Math.max(1,r/2)));
  for(let s=0;s<=steps;s++){
    const x=x0+(x1-x0)*s/steps, y=y0+(y1-y0)*s/steps;
    for(let j=Math.max(0,Math.ceil(y-r));j<=Math.min(height-1,Math.floor(y+r));j++){
      for(let i=Math.max(0,Math.ceil(x-r));i<=Math.min(width-1,Math.floor(x+r));i++){
        if((i-x)**2+(j-y)**2<=r*r)mask[j*width+i]=value;
      }
    }
  }
}
