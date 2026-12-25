import { describe, expect, it } from 'vitest';
import { defaultLayout, entryName, fromDesk, placement, validLayout, validPrefix } from './layout';

describe('product photo layout', () => {
  it('centers and fits a landscape without cropping into a rectangular padded canvas', () => {
    expect(placement([2000, 1000], { ...defaultLayout, width: '800', height: '1000', margin: 10 }))
      .toEqual({ x: 80, y: 340, width: 640, height: 320, small: false });
  });

  it('keeps tiny sources native unless upscaling is enabled', () => {
    expect(placement([100, 50], defaultLayout)).toEqual({ x: 550, y: 575, width: 100, height: 50, small: true });
    expect(placement([100, 50], { ...defaultLayout, upscale: true }))
      .toEqual({ x: 60, y: 330, width: 1080, height: 540, small: true });
  });

  it('only accepts known options and complete Desk dimensions', () => {
    expect(fromDesk('#desk-product-v1?w=800&h=1000&output=png').layout)
      .toMatchObject({ width: '800', height: '1000', format: 'png' });
    for (const fragment of ['w=800', 'w=800&w=900&h=800', 'w=5000&h=800', 'output=gif', 'output=png&file=test.png']) {
      expect(fromDesk('#desk-product-v1?' + fragment).state).toBe('invalid');
    }
    expect(validLayout({ ...defaultLayout, width: '512.5' })).toBe(false);
  });

  it('preserves prefixes and ordered roles, but rejects forbidden filename characters', () => {
    expect(validPrefix('器皿-A12')).toBe(true);
    expect(validPrefix('../secret')).toBe(false);
    expect(validPrefix('a\n')).toBe(false);
    expect(entryName('器皿-A12', 0, 'jpeg')).toBe('器皿-A12-01.jpg');
    expect(entryName('器皿-A12', 2, 'jpeg')).toBe('器皿-A12-03.jpg');
  });
});
