// 一次运行的事件只改变正在说话的声音，不修改原始录音。线性音量斜坡与口型的淡出共享时钟。
function cuePlan(events){
  const values={gain:[],openness:[],gaze:[]},init={gain:1,openness:1,gaze:0};
  function value(key,now){
    const curve=values[key];
    for(let n=curve.length-1;n>=0;n--){
      const c=curve[n];
      if(now<c.at)continue;
      let t=Math.min(1,(now-c.at)/c.len);
      if(key!=='gain')t=t*t*(3-2*t);
      return c.start+t*(c.target-c.start);
    }
    return init[key];
  }
  function ramp(key,at,len,target){values[key].push({at,len,start:value(key,at),target})}
  for(const e of events){
    const t=e.t;
    if(e.type==='look'){ramp('gaze',t,.30,1);}
    if(e.type==='duck')ramp('gain',t,.075,.42);
    if(e.type==='restore'){ramp('gain',t,.14,1);ramp('gaze',t+.55,.34,0);}
    if(e.type==='stop'){
      values.gaze=values.gaze.filter(x=>x.at<=t);
      ramp('gain',t,.055,0);ramp('openness',t,.075,0);
      if(value('gaze',t)<.99)ramp('gaze',t,.24,1);
      break;
    }
  }
  return {values,value};
}
// 对白音频的开合包络（10 ms），沿用已验证的口型随音量收放。视线与嘴部独立。
function mouthCurve(pcm,sr){
  const curve=[];let level=0;
  for(let i=0;i<Math.ceil(100*pcm.length/sr);i++){
    const lo=Math.max(0,Math.round((i*.01-.017)*sr)),hi=Math.min(pcm.length,Math.round((i*.01+.017)*sr));let e=0;
    for(let n=lo;n<hi;n++)e+=(pcm[n]/32768)**2;
    const target=.76*Math.min(1,Math.max(0,(Math.sqrt(e/Math.max(1,hi-lo))-.005)/.135)**.58);
    level+=(target-level)*(1-Math.exp(-.010/(target>level?.028:.058)));
    if(level<.007&&target===0)level=0;
    curve.push(level);
  }
  return curve;
}
// 已有朗读分句按原音轨秒数标注。只收掉真实停顿内残留的开口，不动末字、短音节缝和下一句的预开口。
function pauseGain(lines,t){
  // 分句边界按整毫秒标注，保留渲染时钟的亚毫秒精度。
  const ms=t*1000;
  for(let i=0;i<lines.length;i++){
    const end=Math.round(lines[i].end*1000),next=Math.round((lines[i+1]?.start??Infinity)*1000);
    if(ms<=end)return 1;
    // 需有足够长的停顿；为原包络的 17 ms 半窗和 10 ms 采样舍入预留下一句起音。
    if(next-end<180||ms>=next-23)continue;
    const u=Math.min(1,(ms-end)/55);
    return 1-u*u*(3-2*u);
  }
  return 1;
}
// 按原录音秒数平滑进入、保持和释放一次唇形。不读取对方输入或未来来话事件。
function lipWeight(mark,full,t){
  const u=t<full?(t-mark.in)/(full-mark.in):
    t>mark.release?(mark.out-t)/(mark.out-mark.release):1;
  return u*u*(3-2*u);
}
// 只在已标注的双唇音里把开口收至接触，再让位给后面的元音。t 是原始录音秒数，不是重说后的相对时钟。
// 让话时由调用方锁定 t 并传入原有收声包络 openness，让唇部压力随之退出，不能在停声后补做发音。
function contactPose(pose,contacts,t,openness=1){
  if(openness<=0)return pose;
  for(const mark of contacts){
    if(t<=mark.in)break;
    if(t>=mark.out)continue;
    const pressure=lipWeight(mark,mark.closed,t);
    // 继续用原角色的 33 档开口，轻收嘴角；不改眼神、姿势或原声的音量。
    const mouth=Math.round(pose.mouth*(1-pressure)/.76*32)*.76/32;
    return {...pose,mouth,form:pose.form*(1-.48*pressure*openness)};
  }
  return pose;
}
// 已标注的 u 音叠在原双唇音之后，只改变唇形，不覆盖「边」「步」闭合或让话的开口量。
function roundPose(pose,marks,t,openness=1){
  if(openness<=0)return pose;
  for(const mark of marks){
    if(t<=mark.in)break;
    if(t>=mark.out)continue;
    const rounding=lipWeight(mark,mark.full,t)*openness;
    return {...pose,rounding,form:pose.form+(-.16-pose.form)*.91*rounding};
  }
  return pose;
}

export { cuePlan, mouthCurve, pauseGain, contactPose, roundPose };
