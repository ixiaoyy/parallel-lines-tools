import { EncryptedPDFError, ParseSpeeds, PDFDocument, PDFName } from 'pdf-lib';
import { splitPdf } from './split-pdf/service';
import { mergePdf } from './merge-pdf/service';

export type Source = { id: number; file: File };
export type Info = { id: number } & (
  | { pages: number }
  | { issue: 'encrypted' | 'restricted' | 'invalid' }
);
export type Request =
  | { type: 'read'; source: Source }
  | { type: 'release'; ids: number[] }
  | { type: 'extract'; sources: Source[]; range: string }
  | { type: 'merge'; sources: Source[] };
export type Response =
  | { type: 'read'; info: Info[] }
  | { type: 'saved'; file: File }
  | { type: 'failed' };

// 缓存仅随本次页面的 Worker 存活，使用选择时的编号而不是文件名区分同名文件。
const documents = new Map<number, PDFDocument>();

/** 读取文件并返回页数或具体受限原因。不忽略加密，也不把签名、交互表单改写成普通副本。 */
async function inspect({ id, file }: Source): Promise<Info> {
  const cached = documents.get(id);
  if (cached) return { id, pages: cached.getPageCount() };
  try {
    // 独立线程按库的快速批次解析；页面取消和超时仍从主线程终止 Worker。
    const doc = await PDFDocument.load(await file.arrayBuffer(), {
      updateMetadata: false, throwOnInvalidObject: true, parseSpeed: ParseSpeeds.Fast
    });
    const pages = doc.getPageCount();
    if (!pages) return { id, issue: 'invalid' };
    const form = doc.catalog.getAcroForm();
    if (doc.catalog.has(PDFName.of('Perms')) || form?.getFields().length ||
        form?.dict.has(PDFName.of('XFA'))) return { id, issue: 'restricted' };
    documents.set(id, doc);
    return { id, pages };
  } catch (error) {
    // pdf-lib 1.17.1 编译产物会丢失错误子类的原型；只匹配库自身的加密异常，不绕过保护。
    const encrypted = error instanceof Error && error.message === new EncryptedPDFError().message;
    return { id, issue: encrypted ? 'encrypted' : 'invalid' };
  }
}

/** 确认前只读页数，确认后才写一份副本。取消后重试时可用原文件重建缓存。 */
async function perform(request: Exclude<Request, { type: 'release' }>): Promise<Response> {
  // 逐份回传页数，其他已确认文件保留在本次会话内，直到显式移除或终止。
  if (request.type === 'read') return { type: 'read', info: [await inspect(request.source)] };
  const { sources } = request;
  const info: Info[] = [];
  for (const source of sources) info.push(await inspect(source));
  if (info.some(item => 'issue' in item)) return { type: 'read', info };

  const ordered = sources.map(item => documents.get(item.id)!);
  const bytes = request.type === 'extract'
    ? await splitPdf(ordered[0], request.range)
    : await mergePdf(ordered);

  // 大写扩展名和原件名恰好是 merged.pdf 的情况也必须另取文件名。
  const names = new Set(sources.map(({ file }) => file.name.toLowerCase()));
  const stem = request.type === 'extract'
    ? sources[0].file.name.replace(/\.pdf$/i, '') + '-extracted' : 'merged';
  let name = stem + '.pdf';
  for (let n = 2; n <= names.size + 1 && names.has(name.toLowerCase()); n++) {
    name = stem + '-' + n + '.pdf';
  }
  // PDFWriter 用 new Uint8Array(size) 分配普通缓冲区，避免为收窄旧声明再复制整份 PDF。
  const file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: 'application/pdf' });
  return { type: 'saved', file };
}

// 主线程只在未移除当前待读文件时发清理消息。释放缓存不结束在读任务。
self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'release') {
    for (const id of data.ids) documents.delete(id);
    return;
  }
  perform(data).then(result => self.postMessage(result), () => self.postMessage({ type: 'failed' }));
};
