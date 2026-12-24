import { DocumentError, readDocument, type DocumentText, type SourceError } from '../../../../features/documents/source';
import { compare, type Comparison } from './compare';

export type Message =
  | { type: 'progress'; index: number; stage: 'read' | 'compare'; page?: number; pages?: number }
  | { type: 'error'; index: number; issue: SourceError | 'complex' }
  | { type: 'done'; docs: DocumentText[]; results: Comparison[] };

/** 逐份读取，只把第一份当基准。读取失败或超出比对上限时不把残缺结果当整批完成。 */
self.onmessage = async ({ data }: MessageEvent<{ files: File[]; normalize: boolean }>) => {
  const docs: DocumentText[] = [];
  const results: Comparison[] = [];
  const send = (message: Message) => self.postMessage(message);
  for (const [index, file] of data.files.entries()) {
    send({ type: 'progress', index, stage: 'read' });
    try {
      const doc = await readDocument(file, (page, pages) => {
        if (page === 1 || page === pages || page % 10 === 0) {
          send({ type: 'progress', index, stage: 'read', page, pages });
        }
      });
      docs.push(doc);
      if (index === 0) continue;
      send({ type: 'progress', index, stage: 'compare' });
      const result = compare(docs[0], doc, data.normalize);
      if (!result) return send({ type: 'error', index, issue: 'complex' });
      results.push(result);
    } catch (error) {
      return send({ type: 'error', index, issue: error instanceof DocumentError ? error.issue : 'invalid' });
    }
  }
  send({ type: 'done', docs, results });
};
