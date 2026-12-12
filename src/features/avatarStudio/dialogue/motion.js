/* 倾听动作只读本轮已经到达的检测事件，与画面帧率无关。 */
// 短回应先完成 180 ms 回视，再留出看清对方的时间。只推迟视线放松，不推迟音量恢复。
function releaseAttention(look,restore){
 return Math.max(look+.76,restore+.28);
}
// 用同一时刻协调说话换气和短回应，防止两个动作在不足一秒内各眨一次。
function breathBlink(beat){
 return beat.at+Math.min(.15,(beat.back-beat.at)*.30);
}
// steady 单独控制视线停留；旧版对照不传此参数，仍使用原始倾听节奏。
function naturalPose(events,t,gaze,mouth,mask=7,manual=false,steady=false,beats=[]){
 const ease=(t,a,b)=>{const u=Math.min(1,Math.max(0,(t-a)/(b-a)));return u*u*(3-2*u)};
 const move=(a,b,r)=>a+(b-a)*r;
 const baseX=.70-.68*gaze, baseY=.13*(1-gaze);
 let look=null,release=null,cut=null,fromX=.7,fromY=.13,blinkAt=-Infinity;
 // 回视先到时已抢占换气动作，不应再用被取消的眨眼占位。
 const nearBreath=when=>steady&&beats.some(beat=>{
   const start=breathBlink(beat);
   return beat.deep&&start<=look&&when-start<1;
 });
 // 收到下一个说话信号时，从上一段当时的视线接续；旧的放松动作不再覆盖新一轮。
 function eyes(at){
   if(look===null)return [.70,.13];
   const shift=ease(at,look,look+.18),relax=release===null?0:ease(at,release+.42,release+.79);
   const settle=release===null?0:ease(at,release+1.20,release+1.43);
   const hold=cut===null?0:ease(at,cut+.14,cut+.36)-ease(at,cut+.75,cut+1.01);
   const back=release===null?0:ease(at,release+2.35,release+3.10);
   return [move(fromX,0,shift)+.26*relax+.16*settle-.135*hold+.28*back,
           move(fromY,0,shift)-.27*relax-.07*settle-.125*hold+.47*back];
 }
 for(const e of events){
   if(e.t>t)break;
   if(e.type==='look'){
     // 只撤回尚未开始的眨眼。已合到一半时正常睁开，不从闭眼跳回睁眼。
     if(steady&&blinkAt>=e.t)blinkAt=-Infinity;
     [fromX,fromY]=eyes(e.t);look=e.t;release=null;
   }else if(e.type==='restore'){
     release=steady&&look!==null?releaseAttention(look,e.t):e.t;
     if(e.t-blinkAt>1.65&&!nearBreath(release))blinkAt=steady?release:e.t+.012;
   }else if(e.type==='stop'){
     if(steady&&blinkAt>=e.t)blinkAt=-Infinity;
     if(!manual && look!==null && e.t-blinkAt>1.65&&!nearBreath(e.t+.205))blinkAt=e.t+.205;
     if(manual||look===null)look=null;
     release=null;cut=e.t;break;
   }
 }
 let [x,y]=mask&2&&look!==null?eyes(t):[baseX,baseY];
 const blink=Number.isFinite(blinkAt)&&mask&1?ease(t,blinkAt,blinkAt+.078)-ease(t,blinkAt+.119,blinkAt+.254):0;
 // 快速停声和手动停止没有持续语音证据，不能据此作出探身倾听的动作。
 const engaged=look!==null&&cut!==null&&cut-look>=.28;
 let lean=0;
 if(mask&4&&engaged){
   const dt=t-cut; // 先等 75 ms 的嘴部淡出结束，再用 34 ms 留出停顿。
   lean=.89*ease(dt,.109,.88)-.266*ease(dt,1.23,1.82)-.624*ease(dt,1.84,2.56);
 }
 return {x,y,open:1-blink,lean,mouth};
}
// 给小暖的口腔、舌、牙和上下唇加同一条局部形变；原有头部二维网格与遮罩保持不变。
// 只对内存中已加载的模型执行一次。额外参数为零时，各层都回到原始坐标。
function bindVowels(model){
 const parameter='ParamVowelA',round='ParamVowelU';
 model.parameters.push({id:parameter,name:'Open vowel',min:0,max:1,default:0},
   {id:round,name:'Rounded vowel',min:0,max:1,default:0});
 const inner=model.parts.find(p=>p.id==='mouth_inner');
 for(const part of model.parts.filter(p=>p.deformer===inner.deformer)){
   // 以上齿附近为轴，增加主要向下的开度。上齿不拉长，仍由口腔蒙版裁切。
   const teeth=part.id==='mouth_teeth',stretch=teeth?0:.21;
   const bindings=part.bindings??=[];
   if(stretch)bindings.push({parameter,channel:'scaleY',from:0,to:stretch});
   bindings.push({parameter,channel:'translateY',from:0,to:teeth?1.9:stretch*(part.transform.y-7)});
   // u 收拢两侧，给唇中留一点开度。牙、舌退进口腔蒙版，避免笑纹收窄后留下横向亮条。
   const lift=teeth?0:.18,dy=teeth?10:lift*(part.transform.y+3.8)-(part.id==='mouth_tongue'?9:0);
   bindings.push({parameter:round,channel:'scaleX',from:0,to:-.31},
     {parameter:round,channel:'translateX',from:0,to:-.31*(part.transform.x-inner.transform.x)},
     {parameter:round,channel:'translateY',from:0,to:dy});
   if(lift)bindings.push({parameter:round,channel:'scaleY',from:0,to:lift});
   // 每层顶点是各自贴图的归一化坐标。换算到同一中心，嘴角比唇中收得多，避免整张嘴被均匀压窄。
   const vertices=part.mesh.vertices,offsets=[],rounded=[];
   for(let i=0;i<vertices.length;i+=2){
     const x=part.transform.x-inner.transform.x+vertices[i]*part.width;
     const r2=(x/(inner.width/2))**2;
     offsets.push(-.15*x*(.12+.88*r2)/part.width,-6*r2/(part.height*(1+stretch)));
     rounded.push(-.165*x*r2/part.width,-5.8*r2/(part.height*(1+lift)));
   }
   for(const [id,delta] of [[parameter,offsets],[round,rounded]]){
     part.warps.push({parameter:id,keyforms:[{value:0,offsets:new Array(delta.length).fill(0)},{value:1,offsets:delta}]});
   }
 }
}
// V9 的肩部和颈部两层形变，锚定下半身，不对画面或背景整体缩放。只改变载入内存的副本。
function applyListeningRig(model){
 const body=model.deformers.find(d=>d.id==='bodyWarp'),head=model.deformers.find(d=>d.id==='headDeformer');
 const grid=body.grid.points,form=body.warps.find(w=>w.parameter==='ParamBodyAngleY').keyforms.find(k=>k.value<0);
 for(let i=0;i<grid.length;i+=2){
   const u=Math.min(1,Math.max(0,(grid[i+1]+524.2)/350));
   form.offsets[i]=grid[i]*.044*u*u*(3-2*u);form.offsets[i+1]*=1.23;
 }
 for(const [channel,delta] of [['scaleX',.053],['scaleY',.053],['translateY',-7]]){
   head.bindings.push({parameter:'ParamBodyAngleY',channel,from:delta,to:-delta});
 }
 bindVowels(model);
 return model;
}
function applyPose(actor,p){
 actor.setParameter('ParamEyeBallX',p.x);actor.setParameter('ParamEyeBallY',p.y);
 actor.setParameter('ParamEyeLOpen',p.open);actor.setParameter('ParamEyeROpen',p.open);
 actor.setParameter('ParamBodyAngleY',-10*p.lean);
 actor.setParameter('ParamMouthForm',.12);actor.setParameter('ParamMouthOpenY',p.mouth);
 actor.setParameter('ParamVowelA',p.vowel??0);
 actor.setParameter('ParamVowelU',p.rounding??0);
}

export { naturalPose, applyListeningRig, applyPose, releaseAttention, breathBlink };
