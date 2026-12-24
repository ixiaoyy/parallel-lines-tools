import { describe, expect, it } from 'vitest';
import { BYTES_PER_MIB, readDeskCompressionPreset } from './deskPreset';

describe('Desk image compression preset', () => {
  const parse = (hash: string) => readDeskCompressionPreset(hash, 16384);
  it('keeps 200 KB at exactly 200000 bytes and applies only known options', () => {
    const result = parse('#desk-image-v1?bytes=200000&format=webp&edge=1600');
    expect(result.kind).toBe('ready');
    if (result.kind !== 'ready') return;
    expect(result.values.maxFileSizeInMB * BYTES_PER_MIB).toBe(200000);
    expect(result.values).toMatchObject({ format: 'image/webp', maxWidthOrHeight: 1600 });
  });
  it.each([
    '#desk-image-v1?bytes=200000&format=webp&edge=1600&bytes=1',
    '#desk-image-v1?bytes=200000&format=webp&edge=1600&extra=1',
    '#desk-image-v2?bytes=200000&format=webp&edge=1600',
    '#desk-image-v1?bytes=104857&format=webp&edge=1600',
    '#desk-image-v1?bytes=20971521&format=webp&edge=1600',
    '#desk-image-v1?bytes=200000.5&format=webp&edge=1600',
    '#desk-image-v1?bytes=200000&format=gif&edge=1600',
    '#desk-image-v1?bytes=200000&format=webp&edge=16385',
    '#desk-image-v1?bytes=200000&format=webp&edge=0'
  ])('does not apply an invalid preset: %s', (hash) => {
    expect(parse(hash)).toEqual({ kind: 'invalid' });
  });
  it('leaves the existing manual entry alone', () => {
    expect(parse('')).toEqual({ kind: 'none' });
    expect(parse('#tool')).toEqual({ kind: 'none' });
  });
});
