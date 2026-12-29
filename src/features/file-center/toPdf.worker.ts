import { convertSources } from './pdfPages';
import type { PdfSource, Publication } from './toPdf';

// 每个 Worker 只处理一批，失败不返回原文、文件名、内部异常或半份 PDF。
self.onmessage = ({ data }: MessageEvent<PdfSource[]|Publication>) => {
  convertSources(data).then(file => self.postMessage(file), () => self.postMessage(undefined));
};
