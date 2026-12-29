import JSZip from 'jszip';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { collect, DocumentError, limits } from './source';

type XmlNode = {
  ':@'?: { '@_val'?: string };
  [key: string]: XmlNode[] | string | Record<string, string> | undefined;
};

/** 只看当前文字片段的直接格式，不能把旧格式修订或段落标记的隐藏属性套给正文。 */
function isHiddenRun(run: XmlNode[]) {
  return run.some(node => Array.isArray(node.rPr) && node.rPr.some(property => {
    if (!Array.isArray(property.vanish)) return false;
    // Word 的空元素表示开启；显式关闭须保留文字。
    const value = property[':@']?.['@_val'];
    return !value || !/^(?:0|false|off)$/i.test(value.trim());
  }));
}

/** 从压缩包只流式解压正文 XML，到上限即停，不读取宏、媒体或外链。 */
function bodyXml(part: JSZip.JSZipObject): Promise<string> {
  // JSZip 3.10.2 的文件流实现有 internalStream，但类型声明只公开了流接口。
  const entry = part as JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
  };
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const stream = entry.internalStream('uint8array');
    stream.on('data', chunk => {
      size += chunk.byteLength;
      if (size > limits.xml) {
        stream.pause();
        reject(new DocumentError('large'));
        return;
      }
      chunks.push(chunk);
    }).on('error', reject).on('end', () => {
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      try {
        resolve(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      } catch {
        reject(new DocumentError('invalid'));
      }
    }).resume();
  });
}

/** 提取 Word 正文的当前视图。表格内段落也参与原段落计数，删除修订和域指令不进入正文。 */
export async function readWord(file: File) {
  const bytes = await file.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 4));
  if (header.join(',') === '208,207,17,224') throw new DocumentError('protected');
  const zip = await JSZip.loadAsync(bytes);
  const part = zip.file('word/document.xml');
  if (!part || !zip.file('[Content_Types].xml')) throw new DocumentError('invalid');
  const xml = await bodyXml(part);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new DocumentError('invalid');
  }
  const parser = new XMLParser({
    preserveOrder: true, removeNSPrefix: true, trimValues: false,
    // 由解析器一次还原十进制和十六进制字符引用，避免把转义后的字面实体二次解码。
    parseTagValue: false, htmlEntities: true, maxNestedTags: 128,
    ignoreAttributes: (name, path) => name !== 'val' || !/(?:^|[.:])(?:vanish|pStyle)$/.test(String(path))
  });
  const tree = parser.parse(xml) as XmlNode[];
  const root = tree.find(item => Array.isArray(item.document))?.document;
  const body = Array.isArray(root) && root.find(item => Array.isArray(item.body))?.body;
  if (!Array.isArray(body)) throw new DocumentError('invalid');

  const { document, add } = collect(file.name, 'docx');
  let paragraph = 0;
  /** 按 XML 顺序连接文字片段，不在同一段的不同字体之间插入多余空格。 */
  function visit(nodes: XmlNode[], runs?: string[]) {
    for (const node of nodes) {
      for (const [tag, items] of Object.entries(node)) {
        if (!Array.isArray(items)) continue;
        if (['ins','del','moveFrom','moveTo','delText'].includes(tag)) document.revisions = true;
        if (['del','moveFrom','delText','instrText'].includes(tag)) continue;
        if (tag === 'r' && isHiddenRun(items)) {
          document.hiddenText = true;
          continue;
        }
        // 段落样式的 tabs/tab 只指定制表位；正文 r/tab 才产生可见的制表符。
        if (tag === 'tabs') continue;
        if (['drawing','pict','object','AlternateContent'].includes(tag)) {
          document.graphics = true;
          continue;
        }
        if (tag === 'p') {
          const line = ++paragraph;
          const parts: string[] = [];
          visit(items, parts);
          // 只读取本段直接声明的标题层级，保留原段落计数，不按首行或内容猜测标题。
          const props=items.find(item=>Array.isArray(item.pPr))?.pPr
          const style=Array.isArray(props) ? props.find(item=>Array.isArray(item.pStyle))?.[':@']?.['@_val'] : undefined
          const block={line,text:parts.join('')}
          if (style==='Heading1' || style==='Heading2') add({...block,heading:style==='Heading1' ? 1 : 2})
          else add(block)
        } else if (tag === 't' && runs) {
          for (const part of items) if (typeof part['#text'] === 'string') runs.push(part['#text']);
        } else if (tag === 'tab' || tag === 'ptab') runs?.push('\t');
        else if (tag === 'noBreakHyphen') runs?.push('\u2011');
        else if (tag === 'br' || tag === 'cr') runs?.push('\n');
        else visit(items, runs);
      }
    }
  }
  visit(body);
  return document;
}
