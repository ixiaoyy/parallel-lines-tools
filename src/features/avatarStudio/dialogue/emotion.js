import { releaseAttention as relaxAt, breathBlink as blinkAtBeat } from './motion.js';
import { pauseGain } from './articulation.js';

/* 小暖 V11：按起音和尾音定位表演，不读取字词、不控制增益和口型开合。
   kind 是用户选择的表演方向，不是情绪分析结果；level 为表演强度，短句和长句共用。 */
const lineTiming={lead:.72,first:.145,last:.838,duration:3.20};
const initialLead=.34;
const replyDuration=2.05;
const moods=['happy','care','unsure','low'];
function smoothStep(t,a,b){
 const u=Math.min(1,Math.max(0,(t-a)/(b-a)));return u*u*(3-2*u);
}
function softBlink(t,at,d=1){
 return smoothStep(t,at,at+.071*d)-smoothStep(t,at+.114*d,at+.25*d);
}
// 将原声的相邻发声段换算成本轮时钟。短词缝、起止留白和重说前已经跳过的停顿都不表演。
function phraseBeats(lines,offset=0){
 const beats=[];
 for(let i=1;i<lines.length;i++){
   const last=lines[i-1],gap=lines[i].start-last.end;
   const spoken=last.end-Math.max(last.start,offset);
   if(spoken<.38||gap<.29)continue;
   const at=last.end-offset,back=lines[i].start-offset;
   const deep=spoken>=1.38||gap>=.62;
   beats.push({at,back,deep});
 }
 return beats;
}
// 在小暖已知的 10 ms 原声包络里，每个长分句至多选一个明显的局部抬升。
// 返回本轮秒数。避开开头的换气回视（1.53 秒）和末尾的交接，不读取对方的声音。
function phraseAccents(lines,curve,offset=0){
 const marks=[];
 const mean=(i,n)=>curve.slice(i,i+n).reduce((sum,x)=>sum+x,0)/n;
 for(const line of lines){
   const start=Math.max(line.start,offset);
   let best=.18,peak=null;
   // 70 ms 内持续较响，且比先前 120 ms 明显增强；平声和小幅波动不额外表演。
   for(let i=Math.ceil((start+1.80)*100);i<=Math.floor((line.end-.70)*100);i++){
     const power=mean(i-3,7),rise=power-mean(i-20,12);
     if(power>=.40&&rise>best){best=rise;peak=i}
   }
   if(peak!==null)marks.push(peak/100-offset);
 }
 return marks;
}
// 只叠加说话神态。t、events 和 marks 同属本轮时钟；让话、附和都从当下姿势退出，不补演。
function accentPose(pose,kind,t,events,marks){
 if(!pose.emotion)return pose;
 const at=marks.find(p=>t>p-.26&&t<p+.70);
 if(at===undefined)return pose;
 let listening=false,cancel=null;
 for(const e of events){
   if(e.t>t)break;
   if(e.type==='stop'||e.type==='look'||e.type==='duck'){
     if(e.t>=at-.26){cancel=e.t;break}
     if(e.type==='stop')return pose;
     listening=true;
   }else if(e.type==='restore'){
     // 留出回视放松与眨眼时间，避免刚听完「嗯」又紧接着挑眉。
     if(e.t+.76>=at-.26)return pose;
     listening=false;
   }
 }
 if(listening||(cancel!==null&&t>=cancel+.16))return pose;
 const q=(cancel??t)-at,room=cancel===null?1:1-smoothStep(t,cancel,cancel+.16);
 const scale=room*pose.emotion*(kind==='happy'?1:kind==='low'?.34:.62);
 // 眉眼先亮起来，头稍偏、肩再跟上。保留眼球方向、原有眨眼、口型和倾听前倾。
 const beat=(a,b,c,d)=>scale*(smoothStep(q,a,b)-smoothStep(q,c,d));
 const eyes=beat(-.26,-.04,.05,.45),head=beat(-.18,.12,.17,.66),body=beat(-.085,.22,.24,.70);
 return {...pose,browL:pose.browL+.31*eyes,browR:pose.browR+.205*eyes,
   open:Math.min(1,pose.open*(1+.205*eyes)),tilt:pose.tilt-6.6*head,yaw:pose.yaw-2.4*head,
   side:pose.side-1.23*body,breath:Math.min(1,pose.breath+.22*body)};
}
// 稳定回视之后，头和肩先后转向来声。只用本轮 t 前的事件，不因某个字或响度猜测意图。
// 输入是说话姿势和本轮时钟；保留口型、眼球、眨眼以及确认让话之后的前倾。
function attendPose(pose,kind,t,events,end,manual=false){
 if(!moods.includes(kind)||t>=end)return pose;
 let on=null,off=null,cut=null,held=null;
 for(const e of events){
   if(e.t>t)break;
   if(e.type==='look'){
     // 未看稳就过去的弱声不偏头。收势中又听见一句，先稳住当前角度，不再摆第二次。
     if(off===null||off-on<=.18||e.t>=off+.76){on=e.t;off=null}
     else held=e.t;
   }else if(e.type==='restore'&&on!==null){
     if(held===null)off=e.t;
     else{
       // 把动作时钟平移本次等候的时长，继续收势，不改变播放或声音时钟。
       const wait=e.t-held;on+=wait;off+=wait;held=null;
     }
   }
   else if(e.type==='stop'){cut=e.t;break}
 }
 const motionTime=held??t;
 if(on===null||t<=on+.18||off!==null&&motionTime>=off+.76)return pose;
 // 恢复音量或停声后不再加大幅度。持续插话时让原倾听姿势接手，手动停止则尽快回正。
 const phase=Math.min(t,cut??Infinity,off??Infinity)-on;
 if(phase<=.18)return pose;
 const blend=cut===null?1:1-(manual?smoothStep(t,cut,cut+.21):smoothStep(t,cut+.08,cut+.58));
 const level=blend*(1-smoothStep(t,end-.30,end))*(kind==='happy'?1:kind==='low'?.42:.65);
 if(!level)return pose;
 const arc=(a,b,c,d)=>level*smoothStep(phase,a,b)*(off===null?1:1-smoothStep(motionTime,off+c,off+d));
 const brow=arc(.18,.345,.05,.39),head=arc(.20,.45,.20,.72),body=arc(.265,.535,.28,.76);
 return {...pose,browL:pose.browL+.135*brow,browR:pose.browR+.31*brow,
   angleL:pose.angleL-.27*brow,angleR:pose.angleR+.20*brow,eyeSmile:pose.eyeSmile*(1-.5*brow),
   tilt:pose.tilt+7.6*head,yaw:pose.yaw-2.1*head,side:pose.side+.94*body,breath:Math.min(1,pose.breath+.135*body)};
}
// 仅在导入录音已自动让话时调用。spans、cut、t 和 duration 都是本轮播放秒数。
// 让话后的起势保持原样。只让与当前发言连续的语音接住原本要收回的偏头和前倾。
function throughPose(pose,t,cut,spans,duration,mask=7){
 const relax=cut+1.55;
 if(cut===null||t<=relax||t>=duration)return pose;
 let last=cut,since=null,first=null,from=0,blinkAt=null;
 // 新一段若在收势中接上，从当下的程度继续；文件被截在尾音时，也须在原播放结束前放松。
 const weight=now=>since===null?0:
   (from+(1-from)*smoothStep(now,since,since+.46))*
   (1-smoothStep(now,last+.22,Math.min(last+.98,duration)));
 for(const part of spans){
   if(part.last<cut)continue;
   if(part.at>t||part.at-last>.70)break;
   if(part.last<relax+.096){last=part.last;continue}
   const at=Math.max(relax+.096,part.at);
   if(first===null&&at>relax+.45)break;
   if(first===null)first=at;
   from=weight(at);since=at;last=part.last;
   // 让话至少 2.15 秒后，遇到第一处确实停下来的空隙轻眨一次，不因后续短句连眨。
   if(blinkAt===null&&last-cut>=2.15)blinkAt=last+.19;
 }
 const w=weight(t);
 if(!w)return pose;
 const u=t-first,soft=smoothStep(u,.22,.80)-smoothStep(u,.95,2.06);
 const shift=smoothStep(u,.36,.65)-smoothStep(u,.80,1.29);
 const mix=(old,next)=>old+w*(next-old);
 const out={...pose,tilt:mix(pose.tilt,8.6+3*soft),yaw:mix(pose.yaw,-2.3-.9*soft),
   pitch:mix(pose.pitch,-2.7-1.2*soft),side:mix(pose.side,.86+.22*soft),
   browL:mix(pose.browL,.31+.13*soft),browR:mix(pose.browR,.26+.075*soft),
   angleL:mix(pose.angleL,-.52),angleR:mix(pose.angleR,.46),
   breath:mix(pose.breath,.21+.19*soft)};
 if(mask&4)out.lean=mix(pose.lean,.53+.10*soft);
 if(mask&2){out.x-=.088*w*shift;out.y-=.045*w*shift}
 if(mask&1&&blinkAt!==null)out.open*=1-softBlink(t,blinkAt,.95);
 return out;
}
// 不传 beats 时完整保留 V11；空数组表示此段没有足够长的可用停顿。reply 只为自然说完的对话交还目光。
function faceMotion(base,kind,t,start,end,level=1,events=[],solo=true,manual=false,beats=null,reply=false,steady=false){
 const pose={...base,form:.12,browL:0,browR:0,angleL:0,angleR:0,eyeSmile:0,
   yaw:0,pitch:0,tilt:0,side:0,breath:0,emotion:0};
 if(level<=0||!moods.includes(kind))return pose;
 // 在有人开口时先交还视线；确定让话后，原表情在 0.21 秒内退出。短附和则平稳回到原情绪。
 let engagement=0,faded=0,listen=0,heard=0,at=null,release=null,from=0,stopped=false;
 const focus=time=>at===null?0:release!==null?from*(1-smoothStep(time,release+.12,release+.51)):
   from+(1-from)*smoothStep(time,at,at+.18);
 // 音量恢复不等于视线已经离开。再听见一段时从当下的注视程度接续，不重复一次转头。
 let held=0,met=null;
 function attention(time){
   if(at===null)return 0;
   const turn=held+(1-held)*smoothStep(time,at,at+.18);
   if(release===null)return turn;
   const relax=relaxAt(at,release);
   return turn*(1-smoothStep(time,relax,relax+.43));
 }
 for(const e of events){
   if(e.t>t)break;
   if(e.type==='look'){
     if(steady){
       held=attention(e.t);
       if(met===null||e.t-met>=.74)met=e.t;
     }
     from=focus(e.t);at=e.t;release=null;
   }
   else if(e.type==='restore'){from=focus(e.t);release=e.t}
   else if(e.type==='stop'){
     stopped=true;
     faded=smoothStep(t,e.t,e.t+.21);
     // 只在持续插话、完成让话后接上新的倾听神态，不把原先的笑脸带到听人讲话时。
     if(!manual&&at!==null&&release===null&&e.t-at>=.28){
       listen=level*(smoothStep(t,e.t+.08,e.t+.58)-smoothStep(t,e.t+1.55,e.t+2.48));
     }
     break
   }
 }
 engagement=focus(t);
 const watching=steady?attention(t):engagement;
 // 保留原有的防连眨间隔，同时避开稳住目光后推迟的那一次眨眼。
 const afterReaction=when=>!steady||release===null||when-relaxAt(at,release)>=1;
 const turning=at!==null&&t-at<.18;
 if(at!==null)heard=(smoothStep(t,at,at+.17)-smoothStep(t,at+.26,at+.59))*(1-faded)*(1-held);
 const rel=t-start,tail=t-end;
 const handoff=reply&&!solo&&!manual&&!stopped&&tail>=0;
 // 导入录音可能比小暖的台词更长。交接结束后保持待机，不再接回旧附和的视线轨迹。
 if(handoff&&tail>=replyDuration)return {...pose,x:.70,y:.13};
 const s=(v,a,b)=>smoothStep(v,a,b);
 const pre=Math.max(.02,Math.min(.62,start*.89));
 const enter=s(rel,-pre,.02);
 const decay=solo?s(tail,.89,1.6):s(tail,.06,.72);
 const w=level*(1-faded)*(1-decay);
 const a=w*enter;
 if(a<1e-7&&!listen&&!handoff)return pose;
 const look=a*(1-watching);
 // 先吸气，再顺着尾音换气，不随每个音节来回抬肩。
 const inhale=s(rel,-pre,-Math.min(.08,pre*.5)),relax=s(rel,-.04,.62),exhale=s(tail,-.12,.69);
 const inVoice=inhale-.62*relax-.35*exhale;
 const lift=s(rel,-.12,.30)-s(tail,.08,.81);
 let x=0,y=0,open=1,form=.12,browL=0,browR=0,angleL=0,angleR=0,smile=0,
     yaw=0,pitch=0,tilt=0,side=0,breath=0,lean=0,blink=0;
 if(kind==='happy'){
   // 先扬眉，笑意从眼睛到嘴角，尾音后留一下笑眼。
   const grin=s(rel,-.47,.16),spark=s(rel,-.46,-.1)-s(rel,.02,.5);
   browL=.19+.22*spark;browR=.17+.22*spark;angleL=-.08;angleR=.08;
   open=1-.22*grin-.10*s(tail,-.14,.32);smile=.98;
   blink=softBlink(tail,.16,1.12);form=.53+.47*grin;
   x=.05-.1*lift;y=.18;tilt=-5.6*grin;pitch=3.8+1.8*spark;
   side=-.86;breath=.69*inVoice+.16;lean=.10*lift;
 }else if(kind==='care'){
   // 眉心稍稍抬起，歪头听对方；身体慢半拍靠近，眼神仍落在对方身上。
   const warmth=s(rel,-.39,.22),attend=s(rel,-.37,.34)-.26*exhale;
   browL=.37+.035*lift;browR=.31;angleL=-.75;angleR=.65;
   x=-.06;y=.16;open=.97;form=.01+.11*warmth;
   yaw=-3.1;pitch=-2.7;tilt=12.5*warmth;side=1.45*warmth;
   lean=.74*attend;breath=.40*inVoice+.09;blink=softBlink(tail,.72,.92);
 }else if(kind==='unsure'){
   // 先偏开视线，单侧扬眉。头部比眼睛晚回正，保留犹豫的停顿。
   const avert=1-.91*s(tail,.29,.72);
   const hold=1-.68*s(tail,.48,1.02);
   x=.97*avert;y=.23-.35*s(tail,.08,.35);
   browL=.48*hold;browR=-.13*hold;angleL=-.42;angleR=-.19;
   yaw=7.5*hold;pitch=-.6;tilt=-10.0*hold;side=-1.47*hold;
   open=.87;form=-.31+.21*exhale;blink=solo?softBlink(rel,-.40,.82):0;
   breath=.80*(inhale-.64*s(rel,.20,.67)-.25*exhale);
 }else{
   // 视线先垂下，肩膀随呼气落下，尾音后放慢眨眼，不用反复点头表现低落。
   const drop=s(rel,-.38,.59),weight=s(tail,-.29,.47);
   x=-.35-.18*weight;y=-.85;open=.76-.17*drop;
   browL=.13;browR=.12;angleL=-.90;angleR=.90;
   form=-.85-.12*weight;pitch=-6.6-3.4*drop;tilt=2.7;side=.44;
   breath=.85*(inhale-.96*s(rel,-.19,.63));lean=.27*drop;
   blink=softBlink(tail,.07,1.54);
 }
 // 注意力回到别人身上时，先消除偏视和斜姿，不要和正在执行的倾听动作互相争夺。
 const mix=(a,b,k)=>a+k*(b-a);
 // 对话中不额外触发前倾。对方短应声时放松嘴角、抬眉，原有眨眼仍由倾听事件决定。
 const fadeBody=a*(1-.65*watching),expression=a*(1-.53*watching);
 // 说长句时留一点侧向余量，听见人声直接收回视线，避免先向外看一眼再转回来。
 if(!solo){
   x=.33+.51*x;y=.05+.65*y;
   if(beats===null){
     // V11 对照：保持原周期换气及按上次回视计时的眨眼。
     breath+=.19*(1-Math.cos(2*Math.PI*Math.max(0,rel-.4)/3.1));
     if(end-start>4)blink=Math.max(blink,softBlink(t,(at??start)+3.36,.94));
   }else{
     // 短引子后向旁边想一下；长句收尾时垂眼轻眨。先回视，再让头和肩慢半拍跟上。
     for(const beat of beats){
       const {at:pause,back,deep}=beat;
       if(t<pause||t>back+1.53)continue;
       // 遇到来话，消掉当前换气动作，不能因为对方只说了一个「嗯」又补演一遍。
       const interrupt=events.find(e=>e.t<=t&&e.t>=pause-.55&&(e.type==='look'||e.type==='stop'));
       const room=interrupt?1-s(t,interrupt.t,interrupt.t+.16):1;
       // 新回视应从原来正在看的位置出发，不能先撤掉换气的目光再转回来。
       const eyeTime=steady&&turning?at:t;
       const eyeRoom=steady&&turning&&interrupt?.t===at?1:room;
       if(!room&&!eyeRoom)continue;
       const span=back-pause;
       const glance=eyeRoom*(s(eyeTime,pause,pause+Math.min(.15,span*.36))-s(eyeTime,back-.17,back+.035));
       const turn=room*(s(t,pause+.065,back-.035)-s(t,back+.015,back+.52));
       const refill=room*(s(t,pause+.04,back-.02)-s(t,back+.045,back+.73));
       const returnLook=room*(s(t,back-.16,back+.055)-s(t,back+.69,back+1.53));
       const contact=eyeRoom*(s(eyeTime,back-.16,back+.055)-s(eyeTime,back+.69,back+1.53));
       const weight=kind==='low'||kind==='unsure'?.63:1;
       x=mix(x,deep?-.36:.86,glance*weight);
       y=mix(y,deep?-.67:.34,glance);
       x=mix(x,0,contact*weight);y=mix(y,.035,contact*weight);
       yaw+=(deep?-5.4:5.3)*turn;tilt+=(deep?8.7:-4.9)*turn*weight;
       side+=(deep?1.54:-1.12)*turn;
       breath=mix(breath,deep?.97:.81,refill);
       browL+=.12*returnLook;browR+=.09*returnLook;
       // 结束较长的分句后，在停顿内部眨一次；避开刚发生的附和眨眼。
       const closeAt=blinkAtBeat(beat);
       if(deep&&(release===null||closeAt-release>1.35)&&afterReaction(closeAt)){
         blink=Math.max(blink,room*softBlink(t,closeAt,Math.min(1,span*2.37)));
       }
     }
   }
 }
 // 让出尾音处的表情眨眼，先把视线落到对方；附和触发的真实倾听眨眼仍由 base 控制。
 if(handoff)blink=0;
 if(turning){x*=1-watching;y*=1-watching}
 const gazeWeight=turning?a:look;
 // 嘴角和开合仍由原语音节奏控制，不因目光停留而延长。
 Object.assign(pose,{emotion:a,form:mix(.12,form,a*(1-.53*engagement)),browL:expression*browL+a*.17*heard+.35*listen,
  browR:expression*browR+a*.21*heard+.29*listen,angleL:expression*angleL-.56*listen,angleR:expression*angleR+.49*listen,
  eyeSmile:expression*smile,open:base.open*mix(1,open*(1-blink*(1-watching)),look),
  x:mix(base.x,x,gazeWeight),y:mix(base.y,y,gazeWeight),yaw:fadeBody*yaw-1.6*listen,pitch:fadeBody*pitch-2.8*listen,tilt:fadeBody*tilt+7.5*listen,
  side:fadeBody*side+.69*listen,lean:Math.min(1,base.lean+(solo?fadeBody*lean:0)),breath:Math.max(0,Math.min(1,breath*a+.20*listen))});
 if(met!==null){
   // 看稳后轻微调整一次注视点，短时间内再次开口不重新起势。
   const settle=a*watching*(s(t,met+.18,met+.42)-s(t,met+.5,met+.74));
   pose.x-=.072*settle;pose.y-=.038*settle;pose.open*=1-.055*settle;
   pose.tilt+=1.65*settle;
 }
 if(handoff){
   // 眼睛先回正，眉头和肩颈稍后跟上；在稍微移开视线时轻眨一次。音频、嘴形和前倾不参与。
   const connect=level*s(tail,0,.19);
   const rest=s(tail,1.23,1.91);
   const glance=s(tail,.55,.76)-s(tail,.86,1.16);
   const invite=level*(s(tail,.10,.59)-s(tail,1.19,replyDuration));
   const soft=kind==='low'?.55:kind==='unsure'?.81:1;
   pose.x=mix(pose.x,mix(-.09*glance,.70,rest),connect);
   pose.y=mix(pose.y,mix(.04-.06*glance,.13,rest),connect);
   pose.tilt=mix(pose.tilt,kind==='unsure'?-6.6:8.3,invite*soft);
   pose.side=mix(pose.side,kind==='unsure'?-.76:1.08,invite*soft);
   pose.browL=mix(pose.browL,.32,invite*soft);
   pose.browR=mix(pose.browR,.24,invite*soft);
   pose.angleL=mix(pose.angleL,-.40,invite*soft);
   pose.angleR=mix(pose.angleR,.34,invite*soft);
   pose.breath=mix(pose.breath,.34-.18*s(tail,.72,1.35),invite);
   if((release===null||end-release>.41)&&afterReaction(end+1.19))pose.open*=1-level*softBlink(tail,1.19,.96);
 }
 return pose;
}
function setMood(actor,m){
 actor.setParameter('ParamMouthForm',m.form);
 for(const [key,value] of Object.entries({BrowLY:m.browL,BrowRY:m.browR,BrowLAngle:m.angleL,BrowRAngle:m.angleR,
    EyeLSmile:m.eyeSmile,EyeRSmile:m.eyeSmile,AngleX:m.yaw,AngleY:m.pitch,AngleZ:m.tilt,BodyAngleZ:m.side,Breath:m.breath}))
    actor.setParameter('Param'+key,value);
}
// 两条已标注短句共用同一神态和停顿包络。t 为本段播放时钟，clip.mouth 来自该条原声。
// 只在第一个发声段塑形；不根据输入音量猜测字音，音量匹配也不在这里完成。
function initialPair(clip,t,kind,level){
 const local=t-initialLead,head=clip.lines[0],last=clip.lines.at(-1);
 const amp=(clip.mouth[Math.round(local*100)]||0)*pauseGain(clip.lines,local);
 const quant=n=>Math.round(n/.76*32)*.76/32;
 const raw=faceMotion({x:0,y:0,open:1,lean:0,mouth:quant(amp)},kind,t,initialLead+head.start,initialLead+last.end,level);
 const tuned={...raw};
 let vowel=0;
 if(amp>0&&local>=head.start-.023&&local<head.end+.055){
   if(clip.key==='en'){
     // 保留轻微的唇间动作，音量上升时也不把鼻音拉成露齿的大开口。
     tuned.mouth=quant(Math.min(.76/32,amp*.065));
     tuned.form=raw.form*(1-.50*smoothStep(amp,0,.44));
   }else if(clip.key==='a'){
     // 开元音逐渐张开，放松嘴角；末尾交回原始开合，再由停顿规则合唇。
     const weight=smoothStep(local,head.start,head.start+.055)*(1-smoothStep(local,head.end-.082,head.end));
     tuned.mouth=Math.min(.90,quant(amp*(1+.35*weight)));
     tuned.form=raw.form+(-.25-raw.form)*.78*weight*smoothStep(amp,0,.42);
     // V18 只调整首字「啊」的几何形状，沿用 V17 实际开口与嘴角；轻起音和收尾逐渐退出。
     // 直接随播放时间平滑过渡，避免在 10 ms 包络的相邻格点间突然收窄。
     vowel=smoothStep(local,head.start,head.start+.085)*(1-smoothStep(local,head.end-.105,head.end));
   }
 }
 return {raw,tuned,round:vowel>0?{...tuned,vowel}:tuned};
}

export { faceMotion, setMood, lineTiming, phraseBeats, phraseAccents, accentPose, attendPose, throughPose, initialPair, initialLead, replyDuration };
