import { createLayerSetMeasurer, EditorDocument, generateIkiFromLayerSet, packAtlas, parseLayerRoles, partIdsOfRole, ROLE_TABLE, uvRectFor } from '@ikijs/editor';
import { loadIkiModel, type IkiModel } from '@ikijs/format';

export const presets = [
  { id: 'twilight', zh: '暮蓝', en: 'Twilight', hair: '#27314f', edge: '#101527', gleam: '#465b87', eyes: '#54b5c6', outfit: '#3e466f', accent: '#ecb984' },
  { id: 'plum', zh: '莓夜', en: 'Plum', hair: '#4c304f', edge: '#261727', gleam: '#80567d', eyes: '#dc798c', outfit: '#523d6c', accent: '#f3a4af' },
  { id: 'moss', zh: '松雾', en: 'Moss', hair: '#344b43', edge: '#192620', gleam: '#607e6c', eyes: '#a5bb70', outfit: '#3d5b56', accent: '#f1ca8a' }
] as const;
export type PresetId = typeof presets[number]['id'];
export type Palette = { hair: string; eyes: string; outfit: string; accent: string };
export type Look = { preset: PresetId; palette: Palette; skin: number; hairLength: number; eyeWidth: number; faceWidth: number; collarWidth: number; accessory: boolean };
export const BASE_FRAME = { width: 480, height: 560 };
export const SINGLE_PORTRAIT_TOOL = 'pingx-single-portrait@0.1';
export const defaultLook: Look = { preset: 'twilight', palette: presets[0], skin: 0, hairLength: 0, eyeWidth: 0, faceWidth: 0, collarWidth: 0, accessory: true };
const hex = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function shade(color: string, degree: number) {
  const value = Number.parseInt(color.slice(1), 16);
  return '#' + [value >> 16, value >> 8 & 255, value & 255].map(n => Math.round(clamp(n + degree, 0, 255)).toString(16).padStart(2, '0')).join('');
}

function artwork(look: Look): Record<string, string> {
  const { palette: { hair, eyes, outfit, accent }, accessory } = look;
  const edge = shade(hair, -36);
  const gleam = shade(hair, 39);
  const skin = shade('#f9c8b3', look.skin);
  const shadow = shade(skin, -25);
  const left = 184, right = 296;
  const length = 1 + look.hairLength / 170;
  const head = 'M113 163 Q110 100 143 74 Q180 43 240 47 Q302 43 339 76 Q369 105 367 163 L357 239 Q351 286 318 316 Q280 351 240 354 Q200 351 162 316 Q129 286 123 239 Z';
  const outline = '#2b2234';
  const eyeSvg = (cx: number) => '<g transform="translate('+cx+' 232) scale('+(1+look.eyeWidth/160)+' 1)"><path d="M-40 0 Q-17 -26 12 -18 Q32 -15 40 3 Q20 22 -10 19 Q-29 17 -40 0Z" fill="#fff5f3" stroke="#352a3b" stroke-width="4"/><path d="M-40 0 Q-16 -29 12 -19 Q32 -15 40 3" fill="none" stroke="#201b2d" stroke-width="7" stroke-linecap="round"/></g>';
  const irisSvg = (cx: number) => '<g transform="translate('+cx+' 231)"><circle r="18" fill="'+shade(eyes,-31)+'"/><ellipse ry="13" rx="14" cy="4" fill="'+eyes+'"/><ellipse ry="11" rx="6" fill="'+shade(eyes,-78)+'"/><circle r="5" cx="-6" cy="-7" fill="#fffaf6"/><circle r="2.3" cx="7" cy="9" fill="#fffaf6"/></g>';
  const browSvg = (cx: number) => '<path transform="translate('+cx+' 191)" d="M-28 4 Q-4 -10 28 1" stroke="'+edge+'" stroke-width="6" stroke-linecap="round" fill="none"/>';
  return {
    hair_back: '<g transform="translate(0 45) scale(1 '+length+') translate(0 -45)" stroke="'+edge+'" stroke-width="4" stroke-linejoin="round"><path d="M240 33 C120 21 92 95 85 177 Q66 256 97 340 Q50 402 90 456 Q119 446 154 416 Q175 435 202 398 L280 396 Q311 438 333 414 Q369 446 395 451 Q434 389 383 335 Q414 253 393 173 C385 83 352 26 240 33Z" fill="'+hair+'"/><path d="M105 164 Q77 277 121 356 Q78 414 98 438 M372 157 Q401 286 359 356 Q397 405 385 430 M132 303 Q153 347 135 388 M351 303 Q331 347 347 395" fill="none" stroke="'+gleam+'" stroke-width="5" opacity=".64"/></g>',
    body: '<g transform="translate(240 500) scale('+(1+look.collarWidth/230)+' 1) translate(-240 -500)" stroke="'+outline+'" stroke-width="4" stroke-linejoin="round"><path d="M204 306 L272 306 L275 369 Q304 385 329 387 L317 436 L164 436 L150 390 Q198 378 203 362Z" fill="'+skin+'"/><path d="M201 351 Q238 368 274 345 L274 370 Q242 389 203 367Z" fill="'+shadow+'" stroke="none"/><path d="M145 389 Q184 383 200 371 L241 408 L277 371 Q298 383 335 389 Q412 401 431 544 H49 Q63 431 145 389Z" fill="'+outfit+'"/><path d="M102 469 L90 540 M376 469 L390 540" stroke="'+shade(outfit,-26)+'" fill="none"/><path d="M156 386 L197 369 L240 406 L201 443Z M324 386 L279 369 L240 406 L280 443Z" fill="#f5e5d7"/><path d="M222 408 L207 461 L242 447 L271 460 L258 408" fill="'+accent+'"/><path d="M226 424 Q238 407 253 424 L246 447 H238Z" fill="'+shade(accent,-35)+'"/>'+ (accessory ? '<path d="M323 458 l9 15 17 3 -12 12 2 16 -16 -8 -15 8 2 -16 -12 -12 17 -3Z" fill="'+accent+'"/>' : '')+'</g>',
    face: '<g transform="translate(240 0) scale('+(1+look.faceWidth/180)+' 1) translate(-240 0)"><path d="M122 209 Q86 190 91 226 Q92 258 126 258 M358 210 Q394 190 389 226 Q388 258 355 258" fill="'+skin+'" stroke="'+outline+'" stroke-width="4"/><path d="'+head+'" fill="'+skin+'" stroke="'+outline+'" stroke-width="4" stroke-linejoin="round"/><path d="M125 224 Q143 299 183 319 Q211 338 240 346 Q217 357 178 334 Q144 315 130 286Z" fill="'+shadow+'" opacity=".48"/></g>',
    eye_L: eyeSvg(right), eye_R: eyeSvg(left),
    iris_L: irisSvg(right), iris_R: irisSvg(left),
    brow_L: browSvg(right), brow_R: browSvg(left),
    nose: '<path d="M238 250 Q232 269 239 270 Q244 269 245 266" fill="none" stroke="'+shade(shadow,-27)+'" stroke-width="4" stroke-linecap="round"/>',
    mouth: '<path d="M215 292 Q239 301 264 292 Q253 315 238 313 Q224 311 215 292Z" fill="#6c344a" stroke="#432938" stroke-width="3"/><path d="M224 301 Q241 305 256 300 Q252 310 240 310 Q231 309 224 301Z" fill="#eb8d99"/>',
    blush_L: '<ellipse cx="318" cy="270" rx="21" ry="9" fill="#ed7d95" opacity=".67"/>',
    blush_R: '<ellipse cx="162" cy="270" rx="21" ry="9" fill="#ed7d95" opacity=".67"/>',
    hair_front: '<g stroke="'+edge+'" stroke-width="4" stroke-linejoin="round"><path d="M106 217 Q84 165 97 123 Q109 57 171 39 Q216 20 241 37 Q300 17 352 58 Q388 90 389 147 Q397 189 371 218 L357 183 Q361 212 339 235 Q341 192 311 167 Q293 148 285 116 Q269 156 250 179 Q260 150 255 133 Q235 174 206 193 Q219 160 209 140 Q186 168 154 182 Q134 202 129 245 Q115 224 114 193Z" fill="'+hair+'"/><path d="M112 150 Q131 74 194 52 Q171 83 172 105 Q199 65 232 54 M283 53 Q350 64 374 138 M286 77 Q322 77 355 122 M127 152 Q141 119 159 109" stroke="'+gleam+'" stroke-width="7" opacity=".78" fill="none" stroke-linecap="round"/>'+ (accessory ? '<g transform="translate(342 157) rotate(-15)" fill="'+accent+'" stroke="'+shade(accent,-47)+'" stroke-width="2"><path d="M0 -17 L4 -5 L16 0 L4 5 L0 17 L-4 5 L-16 0 L-4 -5Z"/><circle cx="18" cy="-13" r="4"/></g>' : '')+'</g>'
  };
}

type LayerCanvas = { role: string; fileName: string; image: CanvasImageSource };
export async function templateModel(look: Look): Promise<IkiModel> {
  const layers: LayerCanvas[] = [];
  for (const [role, body] of Object.entries(artwork(look))) {
    const image = new Image();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="560">'+body+'</svg>';
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    layers.push({role, fileName: role + '.png', image});
  }
  return rigLayers(layers, BASE_FRAME);
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  return canvas;
}

function rigLayers(layers: LayerCanvas[], frame: { width: number; height: number }): IkiModel {

  const measurer = createLayerSetMeasurer(frame);
  const work = makeCanvas(frame.width, frame.height);
  const ctx = work.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  const crops = new Map<string, { canvas: HTMLCanvasElement; width: number; height: number }>();
  for (const {role, fileName, image} of layers) {
    ctx.clearRect(0, 0, frame.width, frame.height);
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, frame.width, frame.height);
    const measured = measurer.add({role, fileName, rgba: data.data});
    if (!measured) throw new LayerPngError('empty', fileName);
    const {x, y, w, h} = measured.bbox;
    const crop = makeCanvas(w, h);
    crop.getContext('2d')!.drawImage(work, x, y, w, h, 0, 0, w, h);
    crops.set(role, {canvas: crop, width: w, height: h});
  }
  const {layers: measured, turnOptions} = measurer.finish();
  const model = generateIkiFromLayerSet(measured, frame, turnOptions);
  const layout = packAtlas([...crops.entries()].map(([id, {width, height}]) => ({id,width,height})), 3, 4096);
  const atlas = makeCanvas(layout.pageWidth, layout.pageHeight);
  const atlasCtx = atlas.getContext('2d')!;
  const parts = new Set(model.parts.map(p => p.id));
  const assignments = layout.placements.flatMap(placement => {
    atlasCtx.drawImage(crops.get(placement.id)!.canvas, placement.x, placement.y);
    const uv = uvRectFor(placement, {width: layout.pageWidth, height: layout.pageHeight}, 0);
    return partIdsOfRole(placement.id).filter(id => parts.has(id)).map(partId => ({partId, uv}));
  });
  const doc = new EditorDocument(model);
  doc.applyAtlas({textures: [{source: atlas.toDataURL('image/png')}], partTextureAssignments: assignments});
  return doc.toIkiModel();
}

export const layerRoles = ROLE_TABLE.map(({role, required}) => ({role, required}));
export const layerLimits = {count: 24, mb: 20, side: 1024};
const layerRoleIds = new Set(layerRoles.map(({role}) => role));
const roleAliases: ReadonlyMap<string, string> = new Map([
  ['脸', 'face'], ['脸部', 'face'], ['左眼', 'eye_L'], ['右眼', 'eye_R'],
  ['嘴', 'mouth'], ['嘴巴', 'mouth'], ['鼻子', 'nose'], ['身体', 'body'],
  ['前发', 'hair_front'], ['刘海', 'hair_front'], ['后发', 'hair_back'],
  ['左眉', 'brow_L'], ['右眉', 'brow_R'],
  ['eye_white_L', 'eye_L'], ['eye_white_R', 'eye_R'], ['eyebrow_L', 'brow_L'], ['eyebrow_R', 'brow_R']
]);
export type LayerPng = { file: File; width: number; height: number };
export class LayerPngError extends Error {
  constructor(readonly reason: 'count' | 'size' | 'format' | 'dimensions' | 'mismatch' | 'decode' | 'empty', readonly fileName?: string) {
    super(reason + (fileName ? ': ' + fileName : ''));
  }
}

/** 仅按明确的文件名提示部位，不猜测图像内容或左右眼。 */
export function suggestLayerRole(fileName: string): string {
  const name = fileName.replace(/\.png$/i, '').trim().toLowerCase().replace(/[-\s]+/g, '_').replace(/_([lr])$/, (_, side: string) => '_' + side.toUpperCase());
  return roleAliases.get(name) ?? (layerRoleIds.has(name) ? name : '');
}

/** 旧的标准命名素材仍可直接绑定；不完整的名称交给用户确认。 */
export function namedLayerRoles(layers: readonly LayerPng[]): string[] | null {
  try {
    return parseLayerRoles(layers.map(({file}) => file.name)).map(({role}) => role);
  } catch {
    return null; // 缺失、重复或不认识的名称由分配界面提示和修正。
  }
}

/** 创建前检查 Iki 支持的完整部位组合，输入是已分配的部位 ID。 */
export function validateLayerRoles(roles: readonly string[]): void {
  parseLayerRoles(roles.map(role => role + '.png'));
}

/** 读取 PNG 头部并检查整组限制，再允许预览或绑定；也用于向当前选择追加素材。 */
export async function readLayerPngs(files: readonly File[], existing: readonly LayerPng[] = []): Promise<LayerPng[]> {
  if (files.length + existing.length > layerLimits.count) throw new LayerPngError('count');
  const bytes = files.reduce((size, file) => size + file.size, 0) + existing.reduce((size, {file}) => size + file.size, 0);
  if (bytes > layerLimits.mb * 1024 * 1024) throw new LayerPngError('size');
  const layers: LayerPng[] = [];
  let frame = existing[0];
  for (const file of files) {
    const header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
    if (!/\.png$/i.test(file.name) || header.length !== 24 ||
        [137,80,78,71,13,10,26,10].some((byte, i) => header[i] !== byte) ||
        String.fromCharCode(...header.subarray(12, 16)) !== 'IHDR') throw new LayerPngError('format', file.name);
    const dimensions = new DataView(header.buffer);
    const width = dimensions.getUint32(16);
    const height = dimensions.getUint32(20);
    if (!width || !height || width > layerLimits.side || height > layerLimits.side) throw new LayerPngError('dimensions', file.name);
    if (frame && (width !== frame.width || height !== frame.height)) throw new LayerPngError('mismatch', file.name);
    const layer = {file, width, height};
    layers.push(layer);
    frame ??= layer;
  }
  return layers;
}

/** 将通过预检的等尺寸 PNG 按确认的部位生成 Iki，不修改原文件名或原图。 */
export async function importParts(layers: readonly LayerPng[], roles: readonly string[]): Promise<IkiModel> {
  validateLayerRoles(roles);
  const decoded: ImageBitmap[] = [];
  try {
    for (const {file, width, height} of layers) {
      const image = await createImageBitmap(file).catch(() => {
        throw new LayerPngError('decode', file.name);
      });
      decoded.push(image);
      if (image.width !== width || image.height !== height) throw new LayerPngError('decode', file.name);
    }
    return rigLayers(layers.map(({file}, i) => ({role: roles[i], fileName: file.name, image: decoded[i]})), layers[0]);
  } finally { decoded.forEach(image => image.close()); }
}
export async function importIki(file: File): Promise<IkiModel> {
  if (file.size > 6 * 1024 * 1024) throw new Error('Max 6 MB');
  const model = loadIkiModel(await file.text());
  if (model.parts.length > 80 || model.parameters.length > 100 || (model.textures ?? []).length > 4) throw new Error('Model exceeds browser budget');
  for (const texture of model.textures ?? []) {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(texture.source)) throw new Error('Only embedded PNG textures');
    const bytes = Uint8Array.from(atob(texture.source.slice(22, 62)), c => c.charCodeAt(0));
    if (bytes.length < 24 || [137,80,78,71,13,10,26,10].some((v,i) => bytes[i] !== v)) throw new Error('Invalid PNG texture');
    const header = new DataView(bytes.buffer);
    if (header.getUint32(16) > 4096 || header.getUint32(20) > 4096) throw new Error('Texture exceeds 4096 pixels');
  }
  return model;
}

export function normalizeLook(value: unknown): Look {
  const source = (value && typeof value === 'object' ? value : {}) as Partial<Look>;
  const preset = presets.find(item => item.id === source.preset) ?? presets[0];
  const result: Look = {...defaultLook, preset: preset.id, palette:{hair:preset.hair, eyes:preset.eyes, outfit:preset.outfit, accent:preset.accent}};
  for (const key of ['hair','eyes','outfit','accent'] as const) {
    const color = source.palette?.[key];
    if (typeof color === 'string' && hex.test(color)) result.palette[key] = color;
  }
  for (const key of ['skin','hairLength','eyeWidth','faceWidth','collarWidth'] as const) {
    const n = source[key];
    if (typeof n === 'number' && Number.isFinite(n)) result[key] = clamp(n, -30, 30);
  }
  if (typeof source.accessory === 'boolean') result.accessory = source.accessory;
  return result;
}

export const warmLook: Look = {...defaultLook,palette:{hair:'#ffffff',eyes:'#ffffff',outfit:'#ffffff',accent:'#ffffff'}};
let warmAsset: Promise<IkiModel>|undefined;
export async function warmTemplate(look: Look): Promise<IkiModel> {
  warmAsset ??= fetch(new URL('./xiaonuan.iki',import.meta.url)).then(async response=>{
    if(!response.ok)throw new Error('Character asset could not be loaded');
    return importIki(new File([await response.blob()],'xiaonuan.iki'));
  }).catch(error=>{warmAsset=undefined;throw error;});
  const base=await warmAsset;
  const rgb=(hex:string)=>[1,3,5].map(i=>Number.parseInt(hex.slice(i,i+2),16)/255);
  const brightness=1+Math.min(0,look.skin)/100;
  return {...base,parts:base.parts.map(part=>{
    const tint=part.id.startsWith('hair_')?rgb(look.palette.hair):part.id.startsWith('iris_')?rgb(look.palette.eyes):part.id==='face'?[brightness,brightness,brightness]:undefined;
    return tint?{...part,color:[part.color[0]*tint[0],part.color[1]*tint[1],part.color[2]*tint[2],part.color[3]]}:part;
  })};
}
