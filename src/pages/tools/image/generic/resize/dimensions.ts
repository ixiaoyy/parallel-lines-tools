import { bounds, defaults, ResizeError, resizeModes, type Dimensions, type Options } from './types';

const integer = (value: string, max: number) => /^[1-9][0-9]{0,4}$/.test(value) && Number(value) <= max;

/** 只校验当前模式实际使用的字段，不把隐藏的默认高度用于宽度比例计算。 */
export function valid({ mode, width, height, percent }: Options) {
  if (mode === 'percent') return integer(percent,1000);
  if (mode === 'width') return integer(width,bounds.edge);
  if (mode === 'height') return integer(height,bounds.edge);
  return integer(width,bounds.edge) && integer(height,bounds.edge);
}

export function checkSize(size: Dimensions) {
  const [w,h] = size;
  if (![w,h].every(n => Number.isFinite(n) && n >= 1)) throw new ResizeError('invalid');
  if (w > bounds.edge || h > bounds.edge || w * h > bounds.pixels) throw new ResizeError('pixels');
}

/** 适应目标框只缩放，不裁剪或补底。精确模式允许用户明确选择拉伸。 */
export function target(before: Dimensions, options: Options): Dimensions {
  checkSize(before);
  const { mode, width, height, percent, upscale } = options;
  const [w,h] = before;
  const tw = Number(width);
  const th = Number(height);
  let result: Dimensions;
  if (mode === 'exact') result = [tw,th];
  else {
    const factor = mode === 'width' ? tw/w : mode === 'height' ? th/h :
      mode === 'fit' ? Math.min(tw/w,th/h) : Number(percent)/100;
    const scale = upscale ? factor : Math.min(factor,1);
    result = [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];
  }
  checkSize(result);
  return result;
}

/** 仅允许版本化参数和当前模式必要的字段，不能半应用无效预填。 */
export function preset(hash: string) {
  const prefix = '#desk-resize-v1?';
  const manual = { options: defaults, state:'none' as const };
  if (!hash.startsWith('#desk-resize-')) return manual;
  const bad = { options: defaults, state:'invalid' as const };
  if (!hash.startsWith(prefix) || hash.length > 110) return bad;
  const query = new URLSearchParams(hash.slice(prefix.length));
  const mode = resizeModes.find(value => value === query.get('mode'));
  const up = query.get('up');
  if (!mode || (up !== '0' && up !== '1') || (mode === 'exact' && up !== '1')) return bad;
  const keys = ['mode','up', ...(mode === 'percent' ? ['percent'] :
    mode === 'width' ? ['width'] : mode === 'height' ? ['height'] : ['width','height'])];
  if ([...query].length !== keys.length || keys.some(key => query.getAll(key).length !== 1)) return bad;
  const options: Options = { ...defaults, mode, upscale: up === '1',
    width: query.get('width') ?? defaults.width, height: query.get('height') ?? defaults.height,
    percent: query.get('percent') ?? defaults.percent };
  return valid(options) ? { options,state:'ready' as const } : bad;
}
