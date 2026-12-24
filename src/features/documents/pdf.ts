import { getDocument, PDFWorker, PermissionFlag } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { collect, DocumentError, limits } from './source';

// 使用已锁定包的同源指纹资源。文件中的字体名只能命中构建清单，不能决定请求地址。
const resources = import.meta.glob<string>([
  '/node_modules/pdfjs-dist/cmaps/*.bcmap',
  '/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}'
], { eager: true, import: 'default', query: '?url&no-inline', exhaustive: true });

/** 本地 PDF.js 逐页读取文字层。无文字或可疑字形显式报告，不把扫描图当作已读正文。 */
export async function readPdf(file: File, progress: (page: number, pages: number) => void) {
  const { document, add } = collect(file.name, 'pdf');
  // PDF.js 在字体缺失时可能继续返回不完整的文字层，单独记录并停止本份处理。
  let missingData = false;
  class LocalData {
    async fetch({ kind, filename }: { kind: string; filename: string }) {
      const folder = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts';
      const url = resources['/node_modules/pdfjs-dist/' + folder + '/' + filename];
      if (!url) {
        missingData = true;
        throw new DocumentError('font');
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: controller.signal });
        if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new DocumentError('font');
        return new Uint8Array(await response.arrayBuffer());
      } catch {
        missingData = true;
        throw new DocumentError('font');
      } finally {
        clearTimeout(timer);
      }
    }
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const port = new Worker(workerUrl, { type: 'module' });
  const worker = PDFWorker.create({ port });
  const task = getDocument({
    data, worker, isEvalSupported: false,
    useWorkerFetch: false, BinaryDataFactory: LocalData, useWasm: false, disableFontFace: true, stopAtErrors: true
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > limits.pages) throw new DocumentError('large');
    const permissions = await pdf.getPermissions();
    if (permissions && !permissions.includes(PermissionFlag.COPY)) throw new DocumentError('protected');
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      progress(pageNumber, pdf.numPages);
      const page = await pdf.getPage(pageNumber);
      try {
        const { items } = await page.getTextContent();
        if (missingData) throw new DocumentError('font');
        const before = document.blocks.length;
        let line = 0;
        let text = '';
        let uncertain = false;
        for (const item of items) {
          if (!('str' in item)) continue;
          if (/[\uFFFD\uE000-\uF8FF]/.test(item.str)) uncertain = true;
          text += item.str;
          if (item.hasEOL) {
            add({ page: pageNumber, line: ++line, text });
            text = '';
          }
        }
        if (text) add({ page: pageNumber, line: ++line, text });
        if (before === document.blocks.length) document.emptyPages.push(pageNumber);
        if (uncertain) document.uncertainPages.push(pageNumber);
      } finally {
        page.cleanup();
      }
    }
    return document;
  } catch (error) {
    if (missingData) throw new DocumentError('font');
    if (error instanceof Error && error.name === 'PasswordException') throw new DocumentError('protected');
    throw error;
  } finally {
    // 先让文档完成清理握手，再终止自建线程；外层任务负责取消和总时限。
    await task.destroy().finally(() => {
      worker.destroy();
      port.terminate();
    });
  }
}
