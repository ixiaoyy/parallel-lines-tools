import type { IkiModel } from '@ikijs/format';
import type { Cue, Span } from './speech';

type Position = { word?: string; in: number; release: number; out: number };
export interface Clip {
  mouth: number[];
  lines: { start: number; end: number; text?: string }[];
  contacts: (Position & { initial?: string; closed: number })[];
  rounding: (Position & { full: number })[];
}
export interface Options {
  kind: 'happy' | 'care' | 'unsure' | 'low' | 'neutral';
  mask: number;
  steady: boolean;
  follow: boolean;
  through: boolean;
  spans: Span[];
  duration: number;
  pace: 'fixed' | 'phrase' | 'reply' | 'accent';
  seal: boolean;
  contact: 'plain' | 'closed' | 'round';
}
type Channel = 'gain' | 'openness' | 'gaze';
type Ramp = { at: number; len: number; start: number; target: number };
type Frame = Record<string, number>;

export const lineTiming: { lead: number; first: number; last: number; duration: number };
export const initialLead: number;
export const replyDuration: number;
/** 只传入内置小暖的独立深拷贝。原地装配一次局部形变并返回该副本。 */
export function prepareRig(model: IkiModel): IkiModel;
/** 同一组事件生成音量、口型、目光的独立过渡曲线，时钟为本轮秒数。 */
export function cuePlan(events: Cue[]): {
  values: Record<Channel, Ramp[]>;
  value(key: Channel, now: number): number;
};
/** 用单声道 16 位 PCM 和原始采样率生成每 10 ms 的开口包络。 */
export function mouthCurve(pcm: Int16Array, sr: number): number[];
/** offset 是重说起点，t 是本轮秒数；返回供舞台临时叠加的 Iki 参数。 */
export function createPerformance(clip: Clip, offset?: number):
  (t: number, events: Cue[], manual: boolean, options: Options) => Frame;
/** initial 区分首字对照和一句四演；时间包含准备段，强度为 0–1。 */
export function createLine(clip: Clip & { key: string }, initial: boolean):
  (t: number, kind: Options['kind'], level: number, shape: 'raw' | 'tuned' | 'round') => Frame;
