export interface ScreenshotRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface ScreenshotViewport {
  width: number
  height: number
  x: number
  y: number
  dpr: number
  scale: number
  offsetX: number
  offsetY: number
}

export type OcrResult =
  | { kind: 'text'; text: string }
  | { kind: 'empty' | 'capture-failed' | 'recognition-failed' }

export const SCREENSHOT_FAILED = '截图未完成，请重新框选。'
export const SCREENSHOT_EMPTY = '未识别到文字，可手动输入。'
export const SCREENSHOT_OCR_FAILED = '识别失败，可手动输入或重新框选。'

/** 同时核对布局、滚动、缩放和视觉视口，截图偏离原框时不要继续识别。 */
export function sameScreenshotViewport(a: ScreenshotViewport, b: ScreenshotViewport): boolean {
  return a.width === b.width && a.height === b.height && a.x === b.x && a.y === b.y &&
    a.dpr === b.dpr && a.scale === b.scale && a.offsetX === b.offsetX && a.offsetY === b.offsetY
}
