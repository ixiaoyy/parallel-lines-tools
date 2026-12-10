import { IKI_FORMAT_VERSION, StandardParameter as P, type IkiModel, type IkiPart } from '@ikijs/format';
import { SINGLE_PORTRAIT_TOOL } from './model';
import { buildPortraitTurn, SINGLE_TURN_LIMIT, SINGLE_NOD_LIMIT, SINGLE_TILT_LIMIT } from './singlePortraitTurn';
import type { LocateResult, LocatedPortrait } from './singlePortrait.worker';

type Rect = LocatedPortrait['face'];
type PortraitFailure = 'file' | 'size' | 'decode' | 'face' | 'eyes' | 'mouth' | 'timeout' | 'runtime' | 'marks';
type RGB = [number, number, number];
export class PortraitError extends Error {
  constructor(readonly reason: PortraitFailure) { super(reason); }
}
const maxSide = 1024;

function surface(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new PortraitError('runtime');
  return ctx;
}

/** 推理在一次性 Worker 完成，图片不离开浏览器；超时和卸载都结束当前计算。 */
async function locate(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<LocatedPortrait> {
  const image = await createImageBitmap(canvas);
  if (signal.aborted) {
    image.close();
    throw signal.reason;
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./singlePortrait.worker.ts', import.meta.url), {type: 'module'});
    const cleanup = () => {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    const timeout = window.setTimeout(() => { cleanup(); reject(new PortraitError('timeout')); }, 30_000);
    signal.addEventListener('abort', abort, {once: true});
    worker.onmessage = (event: MessageEvent<LocateResult>) => {
      cleanup();
      if ('landmarks' in event.data) resolve(event.data.landmarks);
      else reject(new PortraitError(event.data.error));
    };
    worker.onerror = event => {
      console.warn('avatar_portrait_worker_failed', event.message || 'Worker failed to start');
      cleanup();
      reject(new PortraitError('runtime'));
    };
    worker.postMessage(image, [image]);
  });
}

function pixel(image: ImageData, x: number, y: number): RGB {
  const col = Math.max(0, Math.min(image.width - 1, Math.round(x)));
  const row = Math.max(0, Math.min(image.height - 1, Math.round(y)));
  const i = (row * image.width + col) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2]];
}

const luminance = ([r, g, b]: RGB) => r * .21 + g * .72 + b * .07;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t
];
const cssColor = (c: RGB) => 'rgb(' + c.map(Math.round).join(' ') + ')';

/** 在双眼下方寻找实际嘴部笔触，用邻近肤色估计对比；没有可靠轮廓时返回空。 */
function findMouth(image: ImageData, {face, left, right, mouth}: LocatedPortrait): Rect|null {
  const distance = left.x - right.x;
  const midX = mouth.x;
  const eyeY = (left.y + right.y) / 2;
  const yStart = Math.round(Math.max(eyeY + distance * .5, mouth.y - distance * .22));
  const yEnd = Math.round(Math.min(mouth.y + distance * .22, face.y + face.h, image.height - 1));
  const xStart = Math.round(midX - distance * .44);
  const xEnd = Math.round(midX + distance * .44);
  const vertical = Math.max(2, Math.round(distance * .035));
  const strength = (x: number, y: number) => {
    const a = pixel(image, midX - distance * .48, y);
    const b = pixel(image, midX + distance * .48, y);
    const p = pixel(image, x, y);
    const skin = mix(a, b, (x - midX) / (distance * .96) + .5);
    return Math.max(0, luminance(skin) - luminance(p) + .27 * ((p[0] - p[1]) - (skin[0] - skin[1])));
  };
  function column(x: number, y: number) {
    return Math.max(strength(x, y - vertical), strength(x, y), strength(x, y + vertical));
  }

  let winner = -1;
  let best = 0;
  for (let y = yStart; y <= yEnd; y++) {
    let leftEnergy = 0, rightEnergy = 0;
    const width = Math.round(distance * .27);
    for (let dx = 1; dx <= width; dx++) {
      leftEnergy += Math.min(65, column(Math.round(midX) - dx, y));
      rightEnergy += Math.min(65, column(Math.round(midX) + dx, y));
    }
    const relative = Math.abs(y - mouth.y) / distance;
    const score = (Math.min(leftEnergy, rightEnergy) + .25 * Math.max(leftEnergy, rightEnergy)) / width
      * (1 - Math.min(.38, relative));
    if (score > best) { best = score; winner = y; }
  }
  if (best < 10) return null;
  const lipColumns: number[] = [];
  for (let x = xStart; x <= xEnd; x++) {
    if (column(x, winner) > Math.max(9, best * .34)) lipColumns.push(x);
  }
  if (lipColumns.length < distance * .1) return null;
  const minX = lipColumns[Math.floor(lipColumns.length * .05)];
  const maxX = lipColumns[Math.ceil(lipColumns.length * .95) - 1];
  const width = maxX - minX + 1;
  if (width < distance * .14 || width > distance * .83 || Math.abs((minX + maxX) / 2 - midX) > distance * .14) {
    return null;
  }
  // 画里原本已露出嘴唇或口腔时要盖住整个旧轮廓，不能只按中心线生成窄贴片。
  let top = winner;
  let bottom = winner;
  for(let y=winner-Math.round(distance*.14);y<=winner+Math.round(distance*.22);y++){
    let dark = 0;
    for(let x=minX+Math.round(width*.16);x<=maxX-Math.round(width*.16);x++){
      if(strength(x,y)>Math.max(11,best*.42))dark++;
    }
    if(dark>=width*.22){top=Math.min(top,y);bottom=Math.max(bottom,y);}
  }
  return {x:minX,y:top-1,w:width,h:Math.max(vertical*2,bottom-top+3)};
}

/** 在已定位的眼周用较亮、低饱和度的眼白测宽，并约束在两眼之间的正常比例。 */
function eyeBounds(image:ImageData, center:LocatedPortrait['left'], gap:number):Rect{
  const skin=pixel(image,center.x,center.y+gap*.41);
  const chroma=Math.max(...skin)-Math.min(...skin);
  const strongColumns:number[]=[];
  let top=Infinity,bottom=-Infinity;
  for(let x=Math.round(center.x-gap*.54);x<=center.x+gap*.54;x++){
    let light=0;
    for(let y=Math.round(center.y-gap*.23);y<=center.y+gap*.26;y++){
      const p=pixel(image,x,y);
      if(luminance(p)>luminance(skin)+4 && Math.max(...p)-Math.min(...p)<Math.max(16,chroma*.67)){
        light++;
        top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
    }
    if(light>=2)strongColumns.push(x);
  }
  let cx=center.x, cy=center.y, w=gap*.72, h=gap*.32;
  if(strongColumns.length>gap*.16){
    const x0=strongColumns[0], x1=strongColumns[strongColumns.length-1];
    const midpoint=(x0+x1)/2;
    if(x1-x0>gap*.24&&x1-x0<gap*.99&&Math.abs(midpoint-center.x)<gap*.19){
      cx=midpoint;cy=(top+bottom)/2;
      w=Math.min(gap*.96,Math.max(gap*.55,x1-x0+gap*.22));
      h=Math.min(gap*.54,Math.max(gap*.27,bottom-top+gap*.21));
    }
  }
  return {x:cx-w/2,y:cy-h/2,w,h};
}

/** 动作贴片只覆盖原画的小范围。保留整张原图作底，静止时不改造五官。 */
function makePatch(image: ImageData, feature: Rect, mouth: boolean) {
  const growX = feature.w * (mouth ? .32 : .14);
  const growY = Math.max(feature.h * .60, feature.w * (mouth ? .29 : .13));
  const x = Math.max(1, Math.floor(feature.x - growX));
  const y = Math.max(1, Math.floor(feature.y - growY));
  const width = Math.min(image.width - 1, Math.ceil(feature.x + feature.w + growX)) - x;
  const height = Math.min(image.height - 1, Math.ceil(feature.y + feature.h + growY)) - y;
  const canvas = surface(width, height);
  const ctx = context(canvas);
  const patch = ctx.createImageData(width, height);
  const featureX = feature.x + feature.w / 2;
  const featureY = feature.y + feature.h / 2;
  // 从器官边缘的多点肤色取中段色值，排除眉毛、发丝和唇线的深色像素。
  const sample = (sx: number, sy: number, rx: number, ry: number): RGB => {
    const colors:RGB[] = [];
    for(let row=-2;row<=2;row++)for(let col=-3;col<=3;col++){
      colors.push(pixel(image,sx+col*rx/3,sy+row*ry/2));
    }
    colors.sort((a,b)=>luminance(a)-luminance(b));
    return colors[Math.floor(colors.length * .66)];
  };
  const lowerY = feature.y + feature.h + growY * .64;
  const upperY = feature.y - growY * .65;
  const cheek = mouth
    ? mix(sample(featureX-feature.w*.72,featureY,feature.w*.11,growY*.18),
      sample(featureX+feature.w*.72,featureY,feature.w*.11,growY*.18),.5)
    : sample(featureX,lowerY,feature.w*.29,growY*.22);
  const anchor = (sx: number, sy: number) => {
    const local = sample(sx, sy, feature.w * .18, growY * .17);
    return Math.abs(luminance(local) - luminance(cheek)) > 25 ||
      Math.abs((local[0] - local[2]) - (cheek[0] - cheek[2])) > (mouth?16:27) ? cheek : local;
  };
  const leftX = featureX - feature.w * .22;
  const rightX = featureX + feature.w * .22;
  const topLeft = anchor(leftX,upperY), topRight = anchor(rightX,upperY);
  const bottomLeft = anchor(leftX,lowerY), bottomRight = anchor(rightX,lowerY);
  for (let col = 0; col < width; col++) {
    const top = mix(topLeft,topRight,col/(width-1));
    const bottom = mix(bottomLeft,bottomRight,col/(width-1));
    const dx = Math.abs((x + col - featureX) / (width / 2));
    for (let row = 0; row < height; row++) {
      const i = (row * width + col) * 4;
      const dy = Math.abs((y + row - featureY) / (height / 2));
      const radius = (dx ** 6 + dy ** 6) ** (1/6);
      const opacity = Math.max(0,Math.min(1,(.98 - radius) / (mouth ? .22 : .24)));
      const color = mix(top,bottom,(row+1)/(height+1));
      patch.data[i] = color[0];
      patch.data[i+1] = color[1];
      patch.data[i+2] = color[2];
      patch.data[i+3] = 255 * opacity * opacity * (3 - 2 * opacity);
    }
  }
  ctx.putImageData(patch, 0, 0);

  const cx = feature.x + feature.w / 2 - x;
  const cy = feature.y + feature.h / 2 - y;
  const half = feature.w * (mouth ? .47 : .48);
  // 用原图笔触颜色绘制闭眼线和张嘴内侧，避免用同一张贴纸覆盖不同角色。
  let ink = pixel(image, cx + x, cy + y);
  for (let p = -3; p <= 3; p++) {
    for (let q = -3; q <= 3; q++) {
      const color = pixel(image, x + cx + half * p / 4, y + cy + feature.h * q / 8);
      if (luminance(color) < luminance(ink)) ink = color;
    }
  }
  ctx.beginPath();
  if (mouth) {
    const opening = Math.max(2.6, Math.min(Math.max(feature.w*.15,feature.h*.57),height*.28));
    ctx.moveTo(cx - half, cy);
    ctx.quadraticCurveTo(cx, cy - opening * .95, cx + half, cy);
    ctx.quadraticCurveTo(cx, cy + opening * 2, cx - half, cy);
    ctx.closePath();
    ctx.fillStyle = cssColor(mix(ink, [73, 33, 42], .63));
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx, cy + opening * 1.09, half * .62, opening * .49, 0, 0, Math.PI * 2);
    ctx.fillStyle = cssColor(mix(ink, [194, 105, 112], .69));
    ctx.fill();
    ctx.restore();
  } else {
    ctx.moveTo(cx - half, cy);
    ctx.quadraticCurveTo(cx, cy + feature.h * .29, cx + half, cy - feature.h * .05);
    ctx.strokeStyle = cssColor(mix(ink, [34, 22, 26], .27));
    ctx.lineWidth = Math.max(1, feature.w * .035);
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  return {canvas, x, y};
}

/** 接收一张未拆分的头像立绘，检测五官并生成 Iki 预览；几何可靠时同时绑定小幅头部动作。 */
export type PortraitMarks = Pick<LocatedPortrait,'left'|'right'|'mouth'>;
export type PortraitSource = {name:string;canvas:HTMLCanvasElement;landmarks:LocatedPortrait|null;correction?:PortraitMarks};

export async function makeSinglePortrait(file: File, signal: AbortSignal, onSource?:(source:PortraitSource)=>void): Promise<IkiModel> {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) || !['image/png','image/jpeg','image/webp',''].includes(file.type)) throw new PortraitError('file');
  if (file.size > 12 * 1024 * 1024) throw new PortraitError('size');
  const bitmap = await createImageBitmap(file).catch(() => { throw new PortraitError('decode'); });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = surface(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  try {
    if (Math.min(canvas.width, canvas.height) < 160 || bitmap.width * bitmap.height > 32_000_000) throw new PortraitError('size');
    context(canvas).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
  const name=file.name.replace(/\.[^.]+$/, '') || 'Portrait';
  let landmarks:LocatedPortrait;
  try{landmarks=await locate(canvas,signal);}
  catch(error){if(!signal.aborted)onSource?.({name,canvas,landmarks:null});throw error;}
  signal.throwIfAborted();
  onSource?.({name,canvas,landmarks});
  return buildPortrait({name,canvas,landmarks},landmarks,!!landmarks);
}

/** 重新用标注生成表情贴片。纯手动没有可靠鼻点，只生成眨眼和张嘴。 */
export function adjustSinglePortrait(source:PortraitSource,marks:PortraitMarks):IkiModel{
  const {left,right,mouth}=marks;
  const eyeY=(left.y+right.y)/2, gap=left.x-right.x, eyeX=(left.x+right.x)/2;
  if(![left,right,mouth].every(p=>p.x>=4&&p.x<source.canvas.width-4&&p.y>=4&&p.y<source.canvas.height-4)||
     gap<source.canvas.width*.04||Math.abs(left.y-right.y)>gap*.35||mouth.y-eyeY<gap*.24||
     mouth.y-eyeY>gap*1.7||Math.abs(mouth.x-eyeX)>gap*.55)throw new PortraitError('marks');
  const landmarks=source.landmarks?{...source.landmarks,...marks}:{
    ...marks,face:{x:eyeX-gap,y:eyeY-gap*.65,w:gap*2,h:mouth.y-eyeY+gap*1.25},
    nose:{x:eyeX,y:(eyeY+mouth.y)/2}
  };
  // 点位合法但嘴部笔触太弱时，才用以手动嘴点为中心的比例框。
  const w=gap*.28, h=Math.max(4,gap*.09);
  return buildPortrait(source,landmarks,!!source.landmarks,{x:mouth.x-w/2,y:mouth.y-h/2,w,h});
}

function buildPortrait({name,canvas}:PortraitSource,landmarks:LocatedPortrait,supportsTurn:boolean,manualMouth?:Rect):IkiModel{
  const image = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const mouth = findMouth(image, landmarks) ?? manualMouth;
  if (!mouth) throw new PortraitError('mouth');
  const gap = landmarks.left.x - landmarks.right.x;
  const patches = [
    {...makePatch(image, eyeBounds(image,landmarks.left,gap),false), id: 'ClosedEyeLeft', parameter: P.EyeOpenLeft, from: 1, to: 0},
    {...makePatch(image, eyeBounds(image,landmarks.right,gap),false), id: 'ClosedEyeRight', parameter: P.EyeOpenRight, from: 1, to: 0},
    {...makePatch(image, mouth, true), id: 'OpenMouth', parameter: P.MouthOpen, from: 0, to: 1}
  ];
  const tiles = [{canvas, x: 0, y: 0, id: 'Portrait'}, ...patches];
  const buildTurnMesh = supportsTurn?buildPortraitTurn(image,landmarks,tiles):null;
  const parts = tiles.map<IkiPart>((tile, index) => ({
    id: tile.id, color: [1, 1, 1, 1], order: index,
    width: tile.canvas.width, height: tile.canvas.height,
    transform: {x: tile.x + (tile.canvas.width - canvas.width) / 2, y: (canvas.height - tile.canvas.height) / 2 - tile.y},
    texture: {index, uv: {x: 0, y: 0, width: 1, height: 1}},
    ...(buildTurnMesh ? buildTurnMesh(tile) : {}),
    ...('parameter' in tile ? {bindings: [{parameter: tile.parameter, channel: 'opacity', from: tile.from, to: tile.to}]} : {})
  }));
  return {
    version: IKI_FORMAT_VERSION,
    name,
    generator: {tool: SINGLE_PORTRAIT_TOOL},
    canvas: {width: canvas.width, height: canvas.height},
    parameters: [
      ...(buildTurnMesh ? [
        {id: P.AngleX, min: -SINGLE_TURN_LIMIT, max: SINGLE_TURN_LIMIT, default: 0},
        {id: P.AngleY, min: -SINGLE_NOD_LIMIT, max: SINGLE_NOD_LIMIT, default: 0},
        {id: P.AngleZ, min: -SINGLE_TILT_LIMIT, max: SINGLE_TILT_LIMIT, default: 0}
      ] : []),
      ...[P.EyeOpenLeft, P.EyeOpenRight, P.MouthOpen].map(id => ({id, min: 0, max: 1, default: id === P.MouthOpen ? 0 : 1}))
    ],
    textures: tiles.map(tile => ({source: tile.canvas.toDataURL('image/png')})),
    parts
  };
}
