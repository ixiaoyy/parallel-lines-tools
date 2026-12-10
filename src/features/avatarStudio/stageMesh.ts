import { landParts, type IkiPlayer } from '@ikijs/engine';
import type { IkiModel } from '@ikijs/format';

/** 用渲染引擎的实际变形坐标画网格。大模型只显示原顺序的前 12000 个三角形以内的部件。 */
export function createStageMesh(model:IkiModel){
  let remaining=12000;
  const parts=model.parts.filter(part=>{
    const count=(part.mesh?.indices.length??0)/3;
    if(!count||count>remaining)return false;
    remaining-=count;return true;
  });
  const ids=parts.map(part=>part.id);
  let last=-Infinity;
  return (overlay:HTMLCanvasElement,source:HTMLCanvasElement,player:IkiPlayer,time:number)=>{
    // 独立叠层不进入截图或录制；降低网格刷新频率，不重复每帧解算。
    if(time-last<85)return;
    last=time;
    if(overlay.width!==source.width||overlay.height!==source.height){overlay.width=source.width;overlay.height=source.height;}
    const ctx=overlay.getContext('2d');
    if(!ctx)return;
    const {width,height}=overlay, zoom=Math.min(width/model.canvas.width,height/model.canvas.height);
    ctx.clearRect(0,0,width,height);
    const positions=landParts(model,Object.fromEntries(model.parameters.map(p=>[p.id,player.getParameter(p.id)])),ids);
    ctx.beginPath();
    for(const part of parts){
      const xy=positions.get(part.id);
      const index=part.mesh?.indices;
      if(!xy||!index)continue;
      const x=(i:number)=>width/2+xy[i*2]*zoom;
      const y=(i:number)=>height/2-xy[i*2+1]*zoom;
      for(let i=0;i<index.length;i+=3){
        const a=index[i],b=index[i+1],c=index[i+2];
        ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));ctx.lineTo(x(c),y(c));ctx.closePath();
      }
    }
    ctx.lineWidth=Math.max(1,window.devicePixelRatio||1);
    ctx.strokeStyle='rgba(159,240,233,.6)';
    ctx.stroke();
  };
}
