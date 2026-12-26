import { ParseSpeeds, PDFDocument } from 'pdf-lib';

/** 严格按用户确认的文件顺序复制原页。任何一份失败都不能交付部分结果。 */
export async function mergePdf(sources: PDFDocument[]) {
  if (!sources.length) throw new Error('emptySelection');
  const result = await PDFDocument.create();
  for (const source of sources) {
    if (!source.getPageCount()) throw new Error('emptySource');
    const pages = await result.copyPages(source, source.getPageIndices());
    for (const page of pages) result.addPage(page);
  }
  // 合并结果也在 Worker 中写出，与选页导出一样按快速批次让出执行权。
  return result.save({ addDefaultPage: false, objectsPerTick: ParseSpeeds.Fast });
}
