import { degrees, PDFDocument } from 'pdf-lib';
import { mergePdf } from './service';

describe('mergePdf', () => {
  test('copies every source page in the chosen order and keeps rotation', async () => {
    const a = await PDFDocument.create();
    a.addPage([300, 500]).setRotation(degrees(90));
    a.addPage([301, 500]);
    const b = await PDFDocument.create();
    b.addPage([400, 500]);

    const copy = await PDFDocument.load(await mergePdf([b, a, b]));
    expect(copy.getPages().map(page => page.getWidth())).toEqual([400, 300, 301, 400]);
    expect(copy.getPage(1).getRotation().angle).toBe(90);
    expect(a.getPageCount()).toBe(2);
    expect(b.getPageCount()).toBe(1);
  });

  test('never saves a blank or partial result for an empty source', async () => {
    const a = await PDFDocument.create();
    a.addPage();
    await expect(mergePdf([])).rejects.toThrow('emptySelection');
    await expect(mergePdf([a, await PDFDocument.create()])).rejects.toThrow('emptySource');
  });
});
