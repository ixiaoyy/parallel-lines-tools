import { IMAGE_LIMITS } from '../compress/service';

export const productFormats = ['jpeg', 'webp', 'png'] as const;
export type ProductFormat = typeof productFormats[number];
export type Layout = { width: string; height: string; margin: number; format: ProductFormat; upscale: boolean };
export type Size = readonly [number, number];
export const limits = { ...IMAGE_LIMITS, minCanvas: 256, maxCanvas: 2400, resultBytes: 120 * 1024 * 1024 } as const;
export const defaultLayout: Layout = { width: '1200', height: '1200', margin: 5, format: 'jpeg', upscale: false };
export const margins = [0, 5, 10, 15] as const;
export const sourceTypes = ['image/jpeg', 'image/png', 'image/webp'];

function validDimension(value: string) {
  return /^[0-9]{3,4}$/.test(value) && Number(value) >= limits.minCanvas && Number(value) <= limits.maxCanvas;
}

/** 目标画布与边距都须是工具箱支持的值，不截断错误的工作台参数。 */
export function validLayout(value: Layout) {
  return validDimension(value.width) && validDimension(value.height) &&
    margins.some(margin => margin === value.margin) && productFormats.includes(value.format);
}

/** 工作台仅传尺寸和输出格式；商品编号、文件和顺序始终留在本页。 */
export function fromDesk(fragment: string): { state: 'none' | 'ready' | 'invalid'; layout: Layout } {
  const marker = '#desk-product-v1?';
  if (!fragment.startsWith(marker)) return { state: 'none', layout: defaultLayout };
  const params = new URLSearchParams(fragment.slice(marker.length));
  const keys = [...params.keys()];
  const layout: Layout = {
    ...defaultLayout,
    width: params.get('w') ?? defaultLayout.width,
    height: params.get('h') ?? defaultLayout.height,
    format: (params.get('output') ?? defaultLayout.format) as ProductFormat
  };
  if (!keys.length || new Set(keys).size !== keys.length || keys.some(key => !['w','h','output'].includes(key)) ||
      params.has('w') !== params.has('h') || !validLayout(layout)) return { state: 'invalid', layout: defaultLayout };
  return { state: 'ready', layout };
}

/** 用画布短边计算四侧留白。只等比居中，绝不拉伸、裁切或放大未授权的原图。 */
export function placement(source: Size, options: Layout) {
  const w = Number(options.width);
  const h = Number(options.height);
  const margin = Math.round(Math.min(w, h) * options.margin / 100);
  const fit = Math.min((w - 2 * margin) / source[0], (h - 2 * margin) / source[1]);
  const scale = options.upscale ? fit : Math.min(1, fit);
  const width = Math.max(1, Math.round(source[0] * scale));
  const height = Math.max(1, Math.round(source[1] * scale));
  return { x: Math.floor((w - width) / 2), y: Math.floor((h - height) / 2), width, height, small: fit > 1.25 };
}

/** 商品编号直接用于本机文件名；拒绝路径片段，保留合法中文、数字、字母和分隔符。 */
export function validPrefix(value: string) {
  return !value || /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,47}$/u.test(value);
}

export function entryName(prefix: string, index: number, format: ProductFormat) {
  return (prefix || 'product') + '-' + String(index + 1).padStart(2, '0') + '.' + (format === 'jpeg' ? 'jpg' : format);
}
