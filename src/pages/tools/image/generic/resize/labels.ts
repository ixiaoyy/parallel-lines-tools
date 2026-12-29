import type { Issue } from './types'

/** 同一尺寸处理失败在原页面和文件对话中使用相同提示。 */
export function resizeLabels(msg:(zh:string,en:string)=>string) {
  const labels: Record<Issue,string> = {
    count:msg('单批最多 20 张。','Choose up to 20 files.'),
    batchBytes:msg('本批合计超过 100 MiB。','This batch exceeds 100 MiB.'),
    size:msg('文件为空或超限（SVG 2 MiB，其他 20 MiB）。','Empty or oversized file (SVG: 2 MiB, other files: 20 MiB).'),
    type:msg('不支持此文件类型。','Unsupported file type.'),
    invalid:msg('文件损坏或尺寸无法读取。','Invalid image or unreadable dimensions.'),
    pixels:msg('源图或目标过大，请减小尺寸或拆分动画。','Source or target too large. Reduce dimensions or split animation.'),
    animation:msg('此时仅 GIF 支持动画缩放。','Only GIF animation can be resized here.'),
    vector:msg('SVG 含脚本、链接、样式表或其他不支持的引用。请先保存为独立静态矢量图。','SVG contains unsupported content or references. Save a standalone static vector first.'),
    format:msg('浏览器无法按原格式或帧数输出。','Could not preserve the format or frame count.'),
    failed:msg('本机编码失败，未生成该文件。','Local encoding failed.'),
    outputLimit:msg('已达本批 120 MiB 成品上限。','Batch output limit of 120 MiB reached.')
  };
  return labels
}
