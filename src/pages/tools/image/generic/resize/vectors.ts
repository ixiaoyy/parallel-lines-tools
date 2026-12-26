import { target } from './dimensions';
import { ResizeError, type Dimensions, type Options } from './types';

const svgNamespace = 'http://www.w3.org/2000/svg';

/** 只调整独立静态 SVG，不执行脚本、外部资源或嵌入对象。保持矢量和原 viewBox。 */
export async function vector(file: File, options: Options) {
  if (file.size > 2 * 1024 * 1024) throw new ResizeError('size');
  const text = await file.text();
  if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(text)) throw new ResizeError('vector');
  const doc = new DOMParser().parseFromString(text,'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== svgNamespace || doc.querySelector('parsererror')) throw new ResizeError('invalid');
  for (const element of doc.querySelectorAll('*')) {
    if (element.namespaceURI !== svgNamespace || /^(script|style|foreignObject|image|a|animate\w*|set|discard)$/i.test(element.localName)) {
      throw new ResizeError('vector');
    }
    for (const attr of element.attributes) {
      if (/^on|^base$/i.test(attr.localName) ||
          (attr.localName === 'href' && !/^#[\w.:-]+$/.test(attr.value)) ||
          /\\|@import|\/\*/i.test(attr.value) ||
          /url\s*\(/i.test(attr.value.replace(/url\(\s*(['"]?)#[\w.:-]+\1\s*\)/gi,''))) {
        throw new ResizeError('vector');
      }
    }
  }
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (box && (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0)) {
    throw new ResizeError('invalid');
  }
  const dim = (name: string, fallback: number | undefined, defaultSize: number) => {
    const value = root.getAttribute(name);
    if (!value) return fallback ?? defaultSize;
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(value.trim())) {
      if (value.trim().endsWith('%') && fallback) return fallback;
      throw new ResizeError('vector');
    }
    return parseFloat(value);
  };
  const before: Dimensions = [dim('width',box?.[2],300),dim('height',box?.[3],150)];
  const after = target(before,options);
  if (!box) root.setAttribute('viewBox','0 0 '+before.join(' '));
  root.setAttribute('width',String(after[0]));
  root.setAttribute('height',String(after[1]));
  if (options.mode === 'exact') root.setAttribute('preserveAspectRatio','none');
  const body = new XMLSerializer().serializeToString(root);
  return { blob: new Blob([body],{type:'image/svg+xml'}), before, after };
}
