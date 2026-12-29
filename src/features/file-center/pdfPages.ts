import { addSelection, type PrintedLine } from './pdfText'
import { PageSizes, PDFDocument } from 'pdf-lib';
import { readDocument, type Block } from '../documents/source';
import { IMAGE_LIMITS, validateImageDimensions } from '../../pages/tools/image/generic/compress/service';
import type { PdfSource, Publication } from './toPdf';

const maxPages = 60;
const maxBytes = 120 * 1024 * 1024;
const scale = 3; // A4 正文按 216 dpi 绘制，PDF 阅读端不需要安装相同的中文字体。
const width = Math.round(PageSizes.A4[0] * scale);
const height = Math.round(PageSizes.A4[1] * scale);
const margin = 48 * scale;
const family = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const bodyFont = '35px '+family;

/** 按实际字宽折行，保留段内换行与代理对；异常长的零宽序列不允许无限累积。 */
export function* wrapBody(text: string, available: number, measure: (line: string) => number) {
  let line = '';
  for (const ch of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ')) {
    if (ch === '\n') {
      yield line;
      line = '';
      continue;
    }
    if (line.length >= 2048) throw new Error('pdf_line');
    if (measure(line + ch) > available) {
      if (!line || measure(ch) > available) throw new Error('pdf_glyph');
      yield line;
      line = '';
    }
    line += ch;
  }
  if (line) yield line;
}

/** 仅重排 Word/TXT 可读正文，不把图形、修订记录或原页布局伪装成完整原件。 */
async function addBody(blocks: Block[], append: (page: OffscreenCanvas, lines?:PrintedLine[]) => Promise<void>, selectable=false) {
  const page = new OffscreenCanvas(width, height);
  const ctx = page.getContext('2d');
  if (!ctx) throw new Error('pdf_canvas');
  let y = 0;
  let printed:PrintedLine[]=[];
  try {
    for (const block of blocks) {
      const size=block.heading===1?56:block.heading===2?44:35;
      const font=block.heading ? 'bold '+size+'px '+family : bodyFont;
      const advance=block.heading===1 ? 85 : block.heading===2 ? 70 : 57;
      ctx.font = font;
      for (const line of wrapBody(block.text, width - margin * 2, value => ctx.measureText(value).width)) {
        // 标题后至少留一行正文的位置，不把小节标题孤立在页末。
        if (y > height - margin - (block.heading ? advance+28 : 0)) {
          await append(page,printed);
          printed=[];
          y = 0;
        }
        if (!y) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, width, height);
          if (blocks[0].heading!==1) {
            ctx.fillStyle = '#566579';
            ctx.font = '27px '+family;
            ctx.fillText('正文副本', margin, 106);
            ctx.fillStyle = '#ccdae6';
            ctx.fillRect(margin, 132, width - margin * 2, 2);
          }
          ctx.font = font;
          y = 201;
        }
        ctx.fillStyle=block.heading===2 ? '#234b73' : '#17212f';
        ctx.fillText(line, margin, y);
        // 文字层逐行取自同一排版位置。空行只参与布局，不附带原始数据。
        if (selectable && line.trim()) printed.push({text:line,x:margin,y,size,width:ctx.measureText(line).width,
          advances:Array.from(line,ch=>ctx.measureText(ch).width)});
        y += advance;
      }
      if (block.heading===1) {
        ctx.fillStyle='#ccdae6';
        ctx.fillRect(margin,y-44,width-margin*2,3);
        y+=24;
      } else y+=14;
    }
    if (y) await append(page,printed);
  } finally {
    page.width = page.height = 0;
  }
}

/** 浏览器可能容忍被截断的图片，先检查文件头、结束标记及容器声明长度，避免交付残图。 */
async function readImage(file: File, type: string) {
  const input = file.type === type ? file : new File([file], 'image', { type });
  await validateImageDimensions(input);
  if (type === 'image/webp') {
    const head = new DataView(await input.slice(0, 8).arrayBuffer());
    if (head.getUint32(4, true) + 8 !== input.size) throw new Error('pdf_webp');
  } else {
    const end = type === 'image/png'
      ? [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130] : [255, 217];
    const tail = new Uint8Array(await input.slice(-end.length).arrayBuffer());
    if (!end.every((byte, i) => tail[i] === byte)) throw new Error('pdf_truncated');
  }
  return createImageBitmap(input, { imageOrientation: 'from-image' });
}

/** 逐张按浏览器识别的朝向绘制，保留原图宽高比。白底重编码，不把照片定位信息带进成品。 */
async function addImage(file: File, type: string, append: (page: OffscreenCanvas) => Promise<void>) {
  const bitmap = await readImage(file, type);
  try {
    const { width: w, height: h } = bitmap;
    if (!w || !h || w > IMAGE_LIMITS.dimension || h > IMAGE_LIMITS.dimension || w * h > IMAGE_LIMITS.pixels)
      throw new Error('pdf_pixels');
    const page = new OffscreenCanvas(w, h);
    try {
      const ctx = page.getContext('2d');
      if (!ctx) throw new Error('pdf_canvas');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0);
      await append(page);
    } finally {
      page.width = page.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

/** 顺序写入一张图或一页高清正文；所有输入都实际产出页面后才编码整份文件。 */
export async function convertSources(input: PdfSource[]|Publication): Promise<File> {
  const sources=Array.isArray(input) ? input : [];
  const pdf = await PDFDocument.create();
  let encoded = 0;
  const hasText = sources.some(item => !item.imageType);
  const title = !Array.isArray(input) ? input.blocks[0].text : hasText ? (sources.some(item => item.imageType) ? '图片与正文副本' : '正文副本') : '图片合订';
  pdf.setTitle(title);

  async function append(canvas: OffscreenCanvas, document: boolean, printed?:PrintedLine[]) {
    if (pdf.getPageCount() >= maxPages) throw new Error('pdf_pages');
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.97 });
    encoded += blob.size;
    if (!blob.size || blob.type !== 'image/jpeg' || encoded > maxBytes) throw new Error('pdf_size');
    const image = await pdf.embedJpg(await blob.arrayBuffer());
    if (image.width !== canvas.width || image.height !== canvas.height) throw new Error('pdf_dimensions');
    // 图片与既有单页工具一致按 96 dpi 设页幅，正文固定 A4，不拉伸或截掉边缘。
    const page = pdf.addPage(document ? PageSizes.A4 : [image.width * 0.75, image.height * 0.75]);
    page.drawImage(image, { x: 0, y: 0, ...page.getSize() });
    if (printed?.length) addSelection(page,printed,scale)
  }

  if (!Array.isArray(input)) await addBody(input.blocks,(page,lines)=>append(page,true,lines),true)
  for (const { file, imageType } of sources) {
    const before = pdf.getPageCount();
    if (imageType) await addImage(file, imageType, canvas => append(canvas, false));
    else {
      const doc = await readDocument(file, () => {});
      await addBody(doc.blocks, canvas => append(canvas, true));
    }
    if (pdf.getPageCount() <= before) throw new Error('pdf_missing_page');
  }
  if (!pdf.getPageCount()) throw new Error('pdf_empty');
  const bytes = await pdf.save({ addDefaultPage: false });
  if (!bytes.length || bytes.length > maxBytes) throw new Error('pdf_size');
  return new File([bytes as Uint8Array<ArrayBuffer>], (Array.isArray(input) ? title : '清单') + '.pdf', { type: 'application/pdf' });
}
