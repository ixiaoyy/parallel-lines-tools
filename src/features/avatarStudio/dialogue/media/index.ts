import type { Cue, Mode } from '../speech';
import hostUrl from './host.wav?url';
import altUrl from './alt.wav?url';
import enUrl from './en-matched.wav?url';
import aUrl from './a-matched.wav?url';
import lineUrl from './line.wav?url';
import longUrl from './addition.wav?url';
import changeUrl from './change.pcm?url';
import laterUrl from './later.pcm?url';
import ackUrl from './ack.pcm?url';
import twiceUrl from './twice.pcm?url';
import haltUrl from './halt.pcm?url';
import musicUrl from './music.pcm?url';
import roomFanUrl from './room-fan.pcm?url';
import roomGuitarUrl from './room-guitar.pcm?url';
import onlyFanUrl from './only-fan.pcm?url';
import onlyGuitarUrl from './only-guitar.pcm?url';

type Line = { start: number; end: number; text?: string };
type Sample = {
  key: string;
  name: string;
  caption: string;
  room?: boolean;
  background?: boolean;
  events: Record<Mode, Cue[]>;
  lines: Line[];
  url: string;
};

export { longUrl };

// 同一份录音的各模式事件均按播放秒数标注。对方声轨为 16 kHz、单声道、16 位有符号小端 PCM。
export const samples: Sample[] = [
  {
    key: "change", name: "明确插话", url: changeUrl,
    caption: "等等，我不想去湖边。",
    lines: [{"start":2.42,"end":2.899,"text":"等等"},{"start":3.093,"end":4.365,"text":"我不想去湖边"}],
    events: {
      normal: [{"type":"look","t":2.496},{"type":"duck","t":2.496},{"type":"stop","t":2.848}],
      classic: [{"type":"look","t":2.496},{"type":"duck","t":2.496},{"type":"stop","t":2.848}],
      quick: [{"type":"look","t":2.496},{"type":"duck","t":2.496},{"type":"stop","t":2.496}],
      gaze: [{"type":"look","t":2.496}],
    }
  },
  {
    key: "later", name: "晚些插话", url: laterUrl,
    caption: "等等，我不想去湖边。",
    lines: [{"start":4.82,"end":5.299,"text":"等等"},{"start":5.493,"end":6.765000000000001,"text":"我不想去湖边"}],
    events: {
      normal: [{"type":"look","t":4.896},{"type":"duck","t":4.896},{"type":"stop","t":5.248}],
      classic: [{"type":"look","t":4.896},{"type":"duck","t":4.896},{"type":"stop","t":5.248}],
      quick: [{"type":"look","t":4.896},{"type":"duck","t":4.896},{"type":"stop","t":4.896}],
      gaze: [{"type":"look","t":4.896}],
    }
  },
  {
    key: "ack", name: "简短附和", url: ackUrl,
    caption: "嗯。",
    lines: [{"start":1.705,"end":1.994,"text":"嗯"}],
    events: {
      normal: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"restore","t":2.208}],
      classic: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"restore","t":2.208}],
      quick: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"stop","t":1.76}],
      gaze: [{"type":"look","t":1.76}],
    }
  },
  {
    key: "twice", name: "先附和，再插话", url: twiceUrl,
    caption: "嗯。　…　等一下，先别说了。",
    lines: [{"start":1.705,"end":1.994,"text":"嗯"},{"start":4.1,"end":4.7379999999999995,"text":"等一下"},{"start":4.953,"end":5.8260000000000005,"text":"先别说了"}],
    events: {
      normal: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"restore","t":2.208},{"type":"look","t":4.16},{"type":"duck","t":4.16},{"type":"stop","t":4.5120000000000005}],
      classic: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"restore","t":2.208},{"type":"look","t":4.16},{"type":"duck","t":4.16},{"type":"stop","t":4.5120000000000005}],
      quick: [{"type":"look","t":1.76},{"type":"duck","t":1.76},{"type":"stop","t":1.76}],
      gaze: [{"type":"look","t":1.76}],
    }
  },
  {
    key: "halt", name: "单字命令", url: haltUrl,
    caption: "别！",
    lines: [{"start":2.36,"end":2.65,"text":"别！"}],
    events: {
      normal: [{"type":"look","t":2.432},{"type":"duck","t":2.432},{"type":"restore","t":2.88}],
      classic: [{"type":"look","t":2.432},{"type":"duck","t":2.432},{"type":"restore","t":2.88}],
      quick: [{"type":"look","t":2.432},{"type":"duck","t":2.432},{"type":"stop","t":2.432}],
      gaze: [{"type":"look","t":2.432}],
    }
  },
  {
    key: "music", name: "只有音乐", url: musicUrl,
    caption: "糖梅仙子之舞 · 无人声",
    lines: [{"start":0,"end":7.2,"text":"器乐播放中"}],
    events: {
      normal: [],
      classic: [],
      quick: [],
      gaze: [],
    }
  },
  {
    key: "room-fan", name: "风扇和耳语", url: roomFanUrl,
    caption: "同一句英文轻声说话",
    room: true, background: false,
    lines: [{"start":1.43,"end":3.56,"text":"Taking a personal day tomorrow."}],
    events: {
      normal: [{"type":"look","t":1.6640000000000001},{"type":"duck","t":1.6640000000000001},{"type":"restore","t":1.76},{"type":"look","t":2.336},{"type":"duck","t":2.336},{"type":"stop","t":2.688}],
      classic: [{"type":"look","t":1.6640000000000001},{"type":"duck","t":1.6640000000000001},{"type":"restore","t":1.76},{"type":"look","t":2.336},{"type":"duck","t":2.336},{"type":"restore","t":2.816}],
      quick: [{"type":"look","t":1.6640000000000001},{"type":"duck","t":1.6640000000000001},{"type":"stop","t":1.6640000000000001}],
      gaze: [{"type":"look","t":1.6640000000000001}],
    }
  },
  {
    key: "room-guitar", name: "吉他和耳语", url: roomGuitarUrl,
    caption: "同一句英文轻声说话",
    room: true, background: false,
    lines: [{"start":1.43,"end":3.56,"text":"Taking a personal day tomorrow."}],
    events: {
      normal: [{"type":"look","t":1.6320000000000001},{"type":"duck","t":1.6320000000000001},{"type":"restore","t":1.952},{"type":"look","t":2.336},{"type":"duck","t":2.336},{"type":"stop","t":2.688}],
      classic: [{"type":"look","t":1.6320000000000001},{"type":"duck","t":1.6320000000000001},{"type":"restore","t":1.952},{"type":"look","t":2.336},{"type":"duck","t":2.336},{"type":"restore","t":2.816}],
      quick: [{"type":"look","t":1.6320000000000001},{"type":"duck","t":1.6320000000000001},{"type":"stop","t":1.6320000000000001}],
      gaze: [{"type":"look","t":1.6320000000000001}],
    }
  },
  {
    key: "only-fan", name: "风扇声", url: onlyFanUrl,
    caption: "只有背景，没有人说话",
    room: true, background: true,
    lines: [{"start":0,"end":7.2,"text":"风扇声 · 无人声"}],
    events: {
      normal: [],
      classic: [],
      quick: [],
      gaze: [],
    }
  },
  {
    key: "only-guitar", name: "吉他声", url: onlyGuitarUrl,
    caption: "只有背景，没有人说话",
    room: true, background: true,
    lines: [{"start":0,"end":7.2,"text":"吉他声 · 无人声"}],
    events: {
      normal: [],
      classic: [],
      quick: [],
      gaze: [],
    }
  },
];

// 朗读标注以对应 WAV 文件开头为零点，不含播放前置留白。
export const speech: Record<'host' | 'alt' | 'en' | 'a' | 'line', {
  url: string;
  lines: Line[];
  contacts: any[];
  rounding: any[];
}> = {
  host: {
    url: hostUrl,
    lines: [{"text":"这周末","start":0.14,"end":0.733},{"text":"我们可以先去湖边散散步","start":1.187,"end":3.542},{"text":"然后找一家安静的小店坐坐","start":4.016,"end":6.685}],
    contacts: [
      {"word":"周末","initial":"m","in":0.425,"closed":0.465,"release":0.51,"out":0.555},
      {"word":"我们","initial":"m","in":1.27,"closed":1.317,"release":1.354,"out":1.398},
      {"word":"湖边","initial":"b","in":2.605,"closed":2.649,"release":2.683,"out":2.723},
      {"word":"散散步","initial":"b","in":3.292,"closed":3.328,"release":3.357,"out":3.398},
    ],
    rounding: [
      {"word":"湖","in":2.435,"full":2.555,"release":2.624,"out":2.715},
      {"word":"步","in":3.334,"full":3.408,"release":3.531,"out":3.655},
    ]
  },
  alt: {
    url: altUrl,
    lines: [{"text":"那我们就不去湖边了","start":0.12,"end":1.901},{"text":"你想去哪里","start":2.794,"end":3.961}],
    contacts: [
      {"word":"我们","initial":"m","in":0.42,"closed":0.463,"release":0.507,"out":0.55},
      {"word":"就不","initial":"b","in":0.888,"closed":0.929,"release":0.97,"out":1.012},
      {"word":"湖边","initial":"b","in":1.474,"closed":1.515,"release":1.546,"out":1.588},
    ],
    rounding: [
      {"word":"不","in":0.953,"full":1.017,"release":1.07,"out":1.155},
      {"word":"湖","in":1.315,"full":1.417,"release":1.494,"out":1.586},
    ]
  },
  en: { url: enUrl, lines: [{"start":0.12,"end":0.405},{"start":0.865,"end":1.24}], contacts: [], rounding: [] },
  a: { url: aUrl, lines: [{"start":0.14,"end":0.375},{"start":0.835,"end":1.205}], contacts: [], rounding: [] },
  line: { url: lineUrl, lines: [{"start":0.145,"end":0.838,"text":"我知道了。"}], contacts: [], rounding: [] }
};

export const credits: string = `声音来源 / Audio credits

中文台词由 Microsoft Huihui Desktop（小暖及长句样例）和 Microsoft Kangkang（对话中的另一方）离线合成，非声音克隆。「嗯」「啊」仅对首字做电平匹配（+6.677 / −6.677 dB），「我在」使用各自的原声。
Mandarin lines were synthesized offline with Microsoft Huihui Desktop (Xiaonuan and the long sample) and Microsoft Kangkang (the other speaker), without voice cloning. Only the opening syllables of the two short lines were level-matched.

耳语 / Whisper · Hey Lemon, Streaming Dictation ASR — Harras Mansoor, Muhammad Wisal, Hassan Bhatti, Masood Shakir
https://huggingface.co/datasets/hey-lemon/streaming-dictation-asr/tree/1aa347ee84acd5f8c83e8d0e23532c2e170062b6
CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/
两组混音均使用 043-slack-whisper.wav 的 0.54–2.70 秒，调节电平后从背景第 1.40 秒起混入，转为 16 kHz 单声道。人声和背景为分开录制。
Both mixes use the same excerpt of 043-slack-whisper.wav (0.54–2.70 s), level-adjusted, mixed into separately recorded backgrounds at 1.40 s and converted to 16 kHz mono.

电脑风扇 / Computer 2 (Ventilation) — Joseph SARDIN · 0.75–7.95 s
https://bigsoundbank.com/computer-2-ventilation-s0126.html
CC0 · https://creativecommons.org/publicdomain/zero/1.0/

吉他 / AcousticGuitarSample — RyGuy · 8.0–15.2 s
https://commons.wikimedia.org/wiki/File:AcousticGuitarSample.ogg
作者释为公有领域 / Released into the public domain by the author.

糖梅仙子之舞 / Dance of the Sugar Plum Fairy — P. I. Tchaikovsky, performed by Kevin MacLeod
https://commons.wikimedia.org/wiki/File:Kevin_MacLeod_-_P_I_Tchaikovsky_Dance_of_the_Sugar_Plum_Fairy.ogg
CC BY 3.0 · https://creativecommons.org/licenses/by/3.0/
截取 1.0–8.2 秒，转为 16 kHz 单声道并调整音量，与小暖朗读混合。使用录音不代表演奏者为本站背书。
Excerpt (1.0–8.2 s), converted to 16 kHz mono, level-adjusted and mixed with Xiaonuan’s speech. No endorsement is implied.`;
