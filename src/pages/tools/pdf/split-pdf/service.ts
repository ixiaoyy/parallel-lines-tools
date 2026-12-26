import { ParseSpeeds, PDFDocument } from 'pdf-lib';
import { pageNumbers, selection } from './selection';

/** 保留旧页码查询接口的裁剪、忽略、反向归一和去重规则；不能用于确认导出。 */
export function parsePageRanges(text: string, total: number): number[] {
  const chosen = selection(text, total, false);
  return typeof chosen === 'string' ? [] : pageNumbers(chosen);
}

/** 从已读取的原件复制选页。写出前按实际页数重新校验，禁止空文档自动补白。 */
export async function splitPdf(source: PDFDocument, text: string) {
  const chosen = selection(text, source.getPageCount());
  if (typeof chosen === 'string' || !chosen.count) throw new Error('invalidSelection');

  const result = await PDFDocument.create();
  const copied = await result.copyPages(source, pageNumbers(chosen).map(page => page - 1));
  for (const page of copied) result.addPage(page);
  // 导出只在 Worker 中运行，沿用读取时的对象批量，减少大文件反复等定时器。
  return result.save({ addDefaultPage: false, objectsPerTick: ParseSpeeds.Fast });
}
