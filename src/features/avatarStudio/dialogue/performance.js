import { naturalPose, applyPose } from './motion.js';
import {
  faceMotion, setMood, lineTiming, phraseBeats, phraseAccents, accentPose, attendPose,
  throughPose, initialPair
} from './emotion.js';
import { cuePlan, pauseGain, contactPose, roundPose } from './articulation.js';

export { applyListeningRig as prepareRig } from './motion.js';
export { cuePlan, mouthCurve } from './articulation.js';
export { lineTiming, initialLead, replyDuration } from './emotion.js';

// 只采集本帧的参数，不写入角色、持久姿势和手调滑杆。未使用的元音会显式归零。
function parameters(pose) {
  const values = {};
  const actor = { setParameter(id, value) { values[id] = value; } };
  applyPose(actor, pose);
  setMood(actor, pose);
  return values;
}

// 读取原录音秒数的开合包络，保持对话和四演共用的 33 档精度。
function quantize(amp) {
  return Math.round(amp / .76 * 32) * .76 / 32;
}

// offset 是重说在原声中的起点；返回的帧函数只接收本轮秒数，和音轨共用时间基准。
export function createPerformance(clip, offset = 0) {
  const start = clip.lines.find(line => line.end > offset).start - offset;
  const end = clip.lines.at(-1).end - offset;
  const pauses = phraseBeats(clip.lines, offset);
  const accents = phraseAccents(clip.lines, clip.mouth, offset);

  return (t, events, manual, options) => {
    const { mask, kind, pace, seal, contact, follow, through, spans, duration } = options;
    const plan = cuePlan(events);
    const cut = events.find(e => e.type === 'stop' && e.t <= t)?.t ?? null;
    const gaze = Math.round(plan.value('gaze', t) * 32) / 32;
    const gain = plan.value('openness', t);
    // 让话只锁定停顿及字内压力的进度，声口仍以原速度在 75 ms 内淡出。
    const sourceTime = offset + (cut ?? t);
    const amp = (clip.mouth[Math.round((t + offset) * 100)] || 0) * gain;
    const jaw = quantize(amp * (seal ? pauseGain(clip.lines, sourceTime) : 1));
    const steady = !!(mask & 2) && kind !== 'neutral' && options.steady;
    const beats = pace === 'fixed' ? null : pauses;
    const base = naturalPose(events, t, gaze, jaw, mask, manual, steady, beats || []);
    const reply = pace === 'reply' || pace === 'accent';
    let pose = faceMotion(base, kind, t, start, end, 1, events, false, manual, beats, reply, steady);
    if (pace === 'accent' && accents.length) pose = accentPose(pose, kind, t, events, accents);
    if (steady && follow) {
      pose = attendPose(pose, kind, t, events, end, manual);
      // 仅已分析的独立文件能提供后续人声，手动让话、采音停止后均不推测。
      if (through && !manual && cut !== null && spans.length) {
        pose = throughPose(pose, t, cut, spans, duration, mask);
      }
    }
    if (!(mask & 2)) { pose.x = base.x; pose.y = base.y; }
    if (!(mask & 1)) pose.open = base.open;
    if (contact !== 'plain') {
      pose = contactPose(pose, clip.contacts, sourceTime, gain);
      if (contact === 'round') pose = roundPose(pose, clip.rounding, sourceTime, gain);
    }
    return parameters(pose);
  };
}

// 短句 t 包含开口前的准备时间；强度只调神态，切换口型不移动音源。
export function createLine(clip, initial) {
  if (initial) {
    return (t, kind, level, shape) => parameters(initialPair(clip, t, kind, level)[shape]);
  }
  const { lead, first, last } = lineTiming;
  return (t, kind, level) => {
    const mouth = quantize(clip.mouth[Math.round((t - lead) * 100)] || 0);
    const base = { x: 0, y: 0, open: 1, lean: 0, mouth };
    return parameters(faceMotion(base, kind, t, lead + first, lead + last, level));
  };
}
