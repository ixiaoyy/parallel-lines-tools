import type { OcrResult, ScreenshotRect, ScreenshotViewport } from '../shared/screenshot.js'
import { sameScreenshotViewport } from '../shared/screenshot.js'

interface CaptureJob {
  id: string
  tabId: number
  windowId: number
  url: string
  startedAt: number
  busy: boolean
  cancelled: boolean
}

const OFFSCREEN_PAGE = 'ocr/offscreen.html'
const MAX_VIEW_PIXELS = 33_554_432
const MAX_OCR_PIXELS = 5_000_000
let activeJob: CaptureJob | null = null

/** 只接受弹窗命中的活动普通网页，不用截图 API 访问任何受限页。 */
export async function armScreenshot(tabId: number): Promise<{ ok: boolean }> {
  if (!chrome.offscreen || activeJob?.busy) return { ok: false }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.url || !/^https?:\/\//.test(tab.url) || tab.id !== tabId || tab.windowId === undefined) {
    return { ok: false }
  }
  const job: CaptureJob = {
    id: crypto.randomUUID(), tabId, windowId: tab.windowId, url: tab.url,
    startedAt: Date.now(), busy: false, cancelled: false,
  }
  activeJob = job
  const result = await chrome.tabs.sendMessage(tabId, {
    type: 'px:screenshot-select', id: job.id,
  }).catch(() => null)
  if (result?.ok === true && !job.cancelled) return { ok: true }
  if (activeJob === job) activeJob = null
  return { ok: false }
}

/** 标签变化和导航让旧框立即失效，即使用户随后切回也不能用旧框截图。 */
export function watchScreenshotTab(): void {
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (activeJob?.windowId === windowId && activeJob.tabId !== tabId) activeJob.cancelled = true
  })
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (activeJob?.tabId === tabId && (change.status === 'loading' || change.url)) {
      activeJob.cancelled = true
    }
  })
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (activeJob?.tabId === tabId) activeJob.cancelled = true
  })
}

export function cancelScreenshot(id: string, sender: chrome.runtime.MessageSender): void {
  if (activeJob?.id !== id || activeJob.tabId !== sender.tab?.id || sender.frameId !== 0) return
  activeJob.cancelled = true
  if (!activeJob.busy) activeJob = null
}

async function stillVisible(
  job: CaptureJob, viewport: ScreenshotViewport, documentId: string,
): Promise<boolean> {
  if (job.cancelled || activeJob !== job) return false
  const [tab] = await chrome.tabs.query({ active: true, windowId: job.windowId })
  if (tab?.id !== job.tabId || tab.url !== job.url) return false
  const reply = (await chrome.tabs.sendMessage(job.tabId, {
    type: 'px:screenshot-viewport', id: job.id,
  }, { documentId }).catch(() => null)) as { viewport?: ScreenshotViewport } | null
  return !job.cancelled && Boolean(reply?.viewport && sameScreenshotViewport(viewport, reply.viewport))
}

function validArea(rect: ScreenshotRect, viewport: ScreenshotViewport): boolean {
  return [rect.left, rect.top, rect.right, rect.bottom, viewport.width, viewport.height,
    viewport.x, viewport.y, viewport.dpr, viewport.scale, viewport.offsetX, viewport.offsetY].every(Number.isFinite) &&
    viewport.scale === 1 && viewport.offsetX === 0 && viewport.offsetY === 0 &&
    viewport.dpr > 0 && rect.left >= 0 && rect.top >= 0 && rect.right <= viewport.width &&
    rect.bottom <= viewport.height && rect.right - rect.left >= 8 && rect.bottom - rect.top >= 8
}

/** 截图只在扩展后台内存中解码并裁剪，只把裁后像素传给本地识别进程。 */
async function cropScreenshot(raw: string, rect: ScreenshotRect, viewport: ScreenshotViewport): Promise<string> {
  const prefix = 'data:image/png;base64,'
  if (!raw.startsWith(prefix) || raw.length > 80 * 1024 * 1024) throw new Error('Invalid capture')
  const binary = atob(raw.slice(prefix.length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
  try {
    if (bitmap.width * bitmap.height > MAX_VIEW_PIXELS) throw new Error('Capture too large')
    const sx = bitmap.width / viewport.width
    const sy = bitmap.height / viewport.height
    if (Math.abs(sx / sy - 1) > 0.025) throw new Error('Capture viewport mismatch')
    const left = Math.floor(rect.left * sx)
    const top = Math.floor(rect.top * sy)
    const width = Math.min(bitmap.width, Math.ceil(rect.right * sx)) - left
    const height = Math.min(bitmap.height, Math.ceil(rect.bottom * sy)) - top
    const scale = Math.min(1, Math.sqrt(MAX_OCR_PIXELS / (width * height)))
    const canvas = new OffscreenCanvas(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Local canvas unavailable')
    ctx.drawImage(bitmap, left, top, width, height, 0, 0, canvas.width, canvas.height)
    const cropped = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let encoded = ''
    for (let i = 0; i < cropped.length; i += 16_384) {
      encoded += String.fromCharCode(...cropped.subarray(i, i + 16_384))
    }
    return btoa(encoded)
  } finally {
    bitmap.close()
  }
}

async function recognizeLocally(crop: string): Promise<OcrResult> {
  const api = chrome.offscreen
  if (!api) return { kind: 'recognition-failed' }
  let timer: number | undefined
  try {
    try {
      await api.createDocument({
        url: OFFSCREEN_PAGE, reasons: ['WORKERS'], justification: 'Recognize cropped text entirely within the extension.',
      })
    } catch (error) {
      // 服务工作线程恢复后可能还有自己的识别页。只复用这一个明确地址。
      const url = chrome.runtime.getURL(OFFSCREEN_PAGE)
      const contexts = await chrome.runtime.getContexts?.({
        contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url],
      })
      if (contexts ? !contexts.length :
        !(await (self as unknown as { clients: { matchAll(): Promise<Array<{ url: string }>> } })
          .clients.matchAll()).some((context) => context.url === url)) throw error
    }
    const timeout = new Promise<OcrResult>((resolve) => {
      timer = self.setTimeout(() => resolve({ kind: 'recognition-failed' }), 25_000)
    })
    const result = await Promise.race([chrome.runtime.sendMessage({ type: 'ocr:recognize', crop }), timeout])
    if (result?.kind === 'text' && typeof result.text === 'string') return { kind: 'text', text: result.text }
    return result?.kind === 'empty' ? { kind: 'empty' } : { kind: 'recognition-failed' }
  } catch {
    return { kind: 'recognition-failed' }
  } finally {
    clearTimeout(timer)
    // 关闭本扩展的识别页释放 worker 和裁后图像，失败不继承到下次框选。
    await api.closeDocument().catch(() => {})
  }
}

export async function captureAndRecognize(
  id: string, rect: ScreenshotRect, viewport: ScreenshotViewport, sender: chrome.runtime.MessageSender,
): Promise<OcrResult> {
  const job = activeJob
  const documentId = sender.documentId
  if (!job || job.cancelled || job.busy || job.id !== id || !documentId || sender.frameId !== 0 ||
      job.tabId !== sender.tab?.id || job.url !== sender.url || Date.now() - job.startedAt > 60_000) {
    return { kind: 'capture-failed' }
  }
  job.busy = true
  try {
    if (!rect || !viewport || !validArea(rect, viewport) || !await stillVisible(job, viewport, documentId)) {
      return { kind: 'capture-failed' }
    }
    const raw = await chrome.tabs.captureVisibleTab(job.windowId, { format: 'png' })
    if (!await stillVisible(job, viewport, documentId)) return { kind: 'capture-failed' }
    const crop = await cropScreenshot(raw, rect, viewport)
    if (job.cancelled) return { kind: 'capture-failed' }
    // 在截屏和裁剪都完成后才显示识别状态，避免把浮窗截进图像。
    await chrome.tabs.sendMessage(job.tabId, {
      type: 'px:screenshot-reading', id,
    }, { documentId }).catch(() => null)
    if (job.cancelled) return { kind: 'capture-failed' }
    const recognized = await recognizeLocally(crop)
    return job.cancelled ? { kind: 'capture-failed' } : recognized
  } catch {
    return { kind: 'capture-failed' }
  } finally {
    if (activeJob === job) activeJob = null
  }
}
