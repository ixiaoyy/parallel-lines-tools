import { DocumentError, readDocument, type DocumentText, type SourceError } from '../../../../features/documents/source';

export type Message = { doc: DocumentText } | { issue: SourceError } | { page: number; total: number };

// 本机解析正文，返回引文位置；没有收到完整文件前不交付半成品。
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  const send = (data: Message) => self.postMessage(data);
  try {
    const doc = await readDocument(file, (page, total) => {
      if (page === 1 || page === total || page % 10 === 0) send({ page, total });
    });
    send({ doc });
  } catch (error) {
    send({ issue: error instanceof DocumentError ? error.issue : 'invalid' });
  }
};
