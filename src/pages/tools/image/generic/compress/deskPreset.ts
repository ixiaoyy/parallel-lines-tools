import type { InitialValuesType } from './types';

const prefix = '#desk-image-v1?';
const formats = { keep: 'keep', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
export const BYTES_PER_MIB = 1024 * 1024;
export const MIN_TARGET_BYTES = 104858;
export const MAX_TARGET_BYTES = 20 * BYTES_PER_MIB;

/** 仅解析工作台版本化片段；所有字段都须合法，未知字段或重复键不能部分生效。 */
export function readDeskCompressionPreset(hash: string, maxEdge: number):
  | { kind: 'none' | 'invalid' }
  | { kind: 'ready'; values: Pick<InitialValuesType, 'maxFileSizeInMB' | 'format' | 'maxWidthOrHeight'> } {
  if (!hash.startsWith('#desk-image-')) return { kind: 'none' };
  if (!hash.startsWith(prefix) || hash.length > 120) return { kind: 'invalid' };
  const params = new URLSearchParams(hash.slice(prefix.length));
  const bytes = params.get('bytes') ?? '';
  const edge = params.get('edge') ?? '';
  const format = params.get('format') ?? '';
  if ([...params].length !== 3 || !/^[1-9][0-9]{0,7}$/.test(bytes) ||
      !/^[1-9][0-9]{0,4}$/.test(edge) || !Object.hasOwn(formats, format) ||
      Number(bytes) < MIN_TARGET_BYTES || Number(bytes) > MAX_TARGET_BYTES || Number(edge) > maxEdge) {
    return { kind: 'invalid' };
  }
  return { kind: 'ready', values: {
    // 除以 2 的幂，整数字节在当前范围内可无损换算，沿用原压缩服务的单位。
    maxFileSizeInMB: Number(bytes) / BYTES_PER_MIB,
    maxWidthOrHeight: Number(edge),
    format: formats[format as keyof typeof formats]
  } };
}
