import { StandardParameter as P, type IkiMesh, type IkiWarp } from '@ikijs/format';
import type { LocatedPortrait } from './singlePortrait.worker';

type Tile = {canvas: HTMLCanvasElement; x: number; y: number};
export const SINGLE_TURN_LIMIT = 10;
export const SINGLE_NOD_LIMIT = 8;
export const SINGLE_TILT_LIMIT = 6;
const GRID_STEPS = 18;

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** 用原图坐标建立一张共用网格。脸部几何不可靠时不生成头部角度，保留眨眼和张嘴。 */
export function buildPortraitTurn(image: ImageData, points: LocatedPortrait, tiles: readonly Tile[]) {
  const { face, left, right, nose, mouth } = points;
  const gap = left.x - right.x;
  const eyeY = (left.y + right.y) / 2;
  const eyeX = (left.x + right.x) / 2;
  if (!Number.isFinite(nose.x + nose.y) || Math.abs(nose.x - eyeX) > gap * .17 ||
      Math.abs(left.y - right.y) > gap * .12 || Math.abs(mouth.x - eyeX) > gap * .19 ||
      nose.y < eyeY + gap * .13 || nose.y > mouth.y + gap * .04) return null;

  const axis = eyeX * .6 + nose.x * .25 + mouth.x * .15;
  const halfWidth = Math.min(face.w * .51, gap * 1.20);
  const top = Math.max(face.y + face.h * .10, eyeY - gap * .70);
  const bottom = Math.min(face.y + face.h * .98, mouth.y + gap * .66);
  const leftEdge = axis - halfWidth;
  const rightEdge = axis + halfWidth;
  if (leftEdge <= 1 || rightEdge >= image.width - 1 || top <= 1 || bottom >= image.height - 1 ||
      eyeY - top < gap * .25 || bottom - mouth.y < gap * .20) return null;

  // 裁到画面边缘、脸上有大块透明缺口时，不移动原图和背景的接缝。
  const alphaAt = (x:number, y:number) => image.data[4 * (Math.round(y) * image.width + Math.round(x)) + 3];
  if ([left, right, nose, mouth].some(p => !(alphaAt(p.x, p.y) > 224)) ||
      [eyeX - gap * .52, eyeX + gap * .52].some(x => !(alphaAt(x, (nose.y + mouth.y) / 2) > 224))) return null;

  const axisMarks = (start:number, end:number, limit:number, edges:readonly number[]) =>
    [...new Set([0, limit, ...edges, ...Array.from({length: GRID_STEPS + 1}, (_, i) => start + (end - start) * i / GRID_STEPS)])]
      .sort((a,b) => a - b);
  const xs = axisMarks(leftEdge, rightEdge, image.width, tiles.flatMap(tile => [tile.x, tile.x + tile.canvas.width]));
  const ys = axisMarks(top, bottom, image.height, tiles.flatMap(tile => [tile.y, tile.y + tile.canvas.height]));

  // 鼻部平移较大，两侧渐弱，因此转向侧的脸颊收窄；固定面部外侧、颈部与背景坐标。
  function shift(x:number, y:number) {
    if (y <= top || y >= bottom) return 0;
    const underMouth = ease((y - mouth.y) / (bottom - mouth.y));
    const nearForehead = ease((eyeY - y) / (eyeY - top));
    const width = halfWidth * (1 - .24 * underMouth - .10 * nearForehead);
    const u = Math.abs(x - axis) / width;
    const vertical = ease((y - top) / (eyeY - top)) * ease((bottom - y) / (bottom - mouth.y));
    return gap * .19 * Math.max(0, 1 - u * u) ** 2 * vertical;
  }

  // 以面部可形变区域的中心为歪头支点，不绕整图中心倾斜肩膀或背景。
  let weightSum = 0, weightedX = 0, weightedY = 0, peak = 0;
  for (const y of ys) for (const x of xs) {
    const weight = shift(x,y);
    weightSum += weight;
    weightedX += x * weight;
    weightedY += y * weight;
    peak = Math.max(peak, weight);
  }
  if (!weightSum) return null;
  const pivotX = weightedX / weightSum;
  const pivotY = weightedY / weightSum;
  const radians = SINGLE_TILT_LIMIT * Math.PI / 180;
  const cosineOffset = Math.cos(radians) - 1;
  const sine = Math.sin(radians);

  /** 底图和表情贴片共享转头、点头和歪头的节点；叠加时保持五官对齐。 */
  return (tile: Tile): {mesh: IkiMesh; warps: IkiWarp[]} => {
    const {width, height} = tile.canvas;
    const columns = xs.filter(x => x >= tile.x && x <= tile.x + width);
    const rows = ys.filter(y => y >= tile.y && y <= tile.y + height);
    const vertices:number[] = [], uvs:number[] = [], indices:number[] = [];
    const turn:number[] = [], nod:number[] = [], tiltLeft:number[] = [], tiltRight:number[] = [];
    for (const y of rows) {
      for (const x of columns) {
        const u = (x - tile.x) / width;
        const v = (y - tile.y) / height;
        vertices.push(u - .5, .5 - v);
        uvs.push(u, v);
        const displacement = shift(x,y);
        const weight = displacement / peak;
        turn.push(displacement / width, 0);
        nod.push(0, displacement * .80 / height);
        const dx = x - pivotX, dy = y - pivotY;
        // 原图向下是正，Iki 网格向上是正；正的歪头值对应向画面右侧倾斜。
        tiltLeft.push((cosineOffset * dx + sine * dy) * weight / width, (sine * dx - cosineOffset * dy) * weight / height);
        tiltRight.push((cosineOffset * dx - sine * dy) * weight / width, (-sine * dx - cosineOffset * dy) * weight / height);
      }
    }
    for (let row = 0; row < rows.length - 1; row++) {
      for (let col = 0; col < columns.length - 1; col++) {
        const topLeft = row * columns.length + col;
        const bottomLeft = topLeft + columns.length;
        indices.push(topLeft, bottomLeft, topLeft + 1, topLeft + 1, bottomLeft, bottomLeft + 1);
      }
    }
    const zero = vertices.map(() => 0);
    return {
      mesh: {vertices, uvs, indices},
      warps: [
        {parameter:P.AngleX, keyforms:[
          {value:-SINGLE_TURN_LIMIT, offsets:turn.map(value => -value)},
          {value:0, offsets:zero},
          {value:SINGLE_TURN_LIMIT, offsets:turn}
        ]},
        {parameter:P.AngleY, keyforms:[
          {value:-SINGLE_NOD_LIMIT, offsets:nod.map(value => -value)},
          {value:0, offsets:zero},
          {value:SINGLE_NOD_LIMIT, offsets:nod}
        ]},
        {parameter:P.AngleZ, keyforms:[
          {value:-SINGLE_TILT_LIMIT, offsets:tiltLeft},
          {value:0, offsets:zero},
          {value:SINGLE_TILT_LIMIT, offsets:tiltRight}
        ]}
      ]
    };
  };
}
