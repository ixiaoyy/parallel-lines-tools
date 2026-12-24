import { DocumentError, readDocument, type SourceError } from '../../../../features/documents/source';
import { extractDocument, type Field, type Extraction } from './fields';

export type Message =
  | { type: 'progress'; index: number; page?: number; pages?: number }
  | { type: 'error'; index: number; issue: SourceError | 'fieldLimit' }
  | { type: 'done'; batch: Extraction };

/** 一次只读取一份文件。拒绝含不可读文件的批次，不静默跳过整份材料。 */
self.onmessage = async ({ data }: MessageEvent<{ files: File[]; fields: Field[]; perPage: boolean }>) => {
  const batch: Extraction = { fields: data.fields, docs: [], records: [] };
  const send = (message: Message) => self.postMessage(message);
  for (const [index, file] of data.files.entries()) {
    send({ type: 'progress', index });
    try {
      const doc = await readDocument(file, (page, pages) => {
        if (page === 1 || page === pages || page % 10 === 0) send({ type: 'progress', index, page, pages });
      });
      batch.docs.push(doc);
      batch.records.push(...extractDocument(doc, index, data.fields, data.perPage));
    } catch (error) {
      const issue = error instanceof DocumentError ? error.issue :
        error instanceof Error && error.message === 'fieldLimit' ? 'fieldLimit' : 'invalid';
      return send({ type: 'error', index, issue });
    }
  }
  send({ type: 'done', batch });
};
