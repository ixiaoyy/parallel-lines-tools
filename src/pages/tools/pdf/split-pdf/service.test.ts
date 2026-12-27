import { PDFDocument } from 'pdf-lib';
import { parsePageRanges, splitPdf } from './service';
import { deskPages, selection, togglePage } from './selection';

describe('parsePageRanges', () => {
  test('should return all pages when input is empty', () => {
    expect(parsePageRanges('', 5)).toEqual([1, 2, 3, 4, 5]);
  });

  test('should parse single page numbers', () => {
    expect(parsePageRanges('1,3,5', 5)).toEqual([1, 3, 5]);
  });

  test('should parse page ranges', () => {
    expect(parsePageRanges('2-4', 5)).toEqual([2, 3, 4]);
  });

  test('should parse mixed page numbers and ranges', () => {
    expect(parsePageRanges('1,3-5', 5)).toEqual([1, 3, 4, 5]);
  });

  test('should handle whitespace', () => {
    expect(parsePageRanges(' 1, 3 - 5 ', 5)).toEqual([1, 3, 4, 5]);
  });

  test('should ignore invalid page numbers', () => {
    expect(parsePageRanges('1,a,3', 5)).toEqual([1, 3]);
  });

  test('should ignore out-of-range page numbers', () => {
    expect(parsePageRanges('1,6,3', 5)).toEqual([1, 3]);
  });

  test('should limit ranges to valid pages', () => {
    expect(parsePageRanges('0-6', 5)).toEqual([1, 2, 3, 4, 5]);
  });

  test('should handle reversed ranges', () => {
    expect(parsePageRanges('4-2', 5)).toEqual([2, 3, 4]);
  });

  test('should remove duplicates', () => {
    expect(parsePageRanges('1,1,2,2-4,3', 5)).toEqual([1, 2, 3, 4]);
  });
});

describe('selection before export', () => {
  test('picks across groups without dropping pages or clearing a lone page into a full export', () => {
    expect(togglePage(undefined, 12)).toBe('12');
    const one = selection('12', 4000);
    const intervals = selection('1,10-15,3800-4000', 4000);
    if (typeof one === 'string' || typeof intervals === 'string') throw new Error('fixture');
    expect(togglePage(one, 12)).toBe('12');
    expect(togglePage(one, 13)).toBe('12–13');
    expect(togglePage(intervals, 12)).toBe('1, 10–11, 13–15, 3800–4000');
    expect(togglePage(intervals, 1)).toBe('10–15, 3800–4000');
  });

  test('shows the actual ordered pages, including reversed, repeated and full-width ranges', () => {
    expect(selection('５－３、1, 5, 6', 6)).toMatchObject({ count: 5, summary: '1, 3–6' });
    expect(selection('', 10)).toMatchObject({ count: 10, summary: '1–10' });
  });

  test('rejects incomplete, mixed and out-of-bounds selections before saving', async () => {
    const source = await PDFDocument.create();
    source.addPage();
    for (const text of ['3-', '1x', '0', '1,2', '1.5', '99', '1,,1', '1-9007199254740992']) {
      await expect(splitPdf(source, text)).rejects.toThrow('invalidSelection');
    }
  });

  test('distinguishes manual all-pages mode from invalid Desk links', () => {
    expect(deskPages('#tool')).toBe('');
    expect(deskPages('#desk-pdf-v1?pages=1%2C3-5')).toBe('1,3-5');
    for (const hash of ['v2?pages=1', 'v1?pages=', 'v1?pages=1&pages=2', 'v1?pages=1&x=1', 'v1?pages=0']) {
      expect(deskPages('#desk-pdf-' + hash)).toBeNull();
    }
  });
});
