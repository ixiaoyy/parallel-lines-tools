import type { OcrResult, ScreenshotRect, ScreenshotViewport } from '../shared/screenshot.js'
import { injectContentScriptIfNeeded } from './site-permissions.js'
import { sameScreenshotViewport } from '../shared/screenshot.js'

interface CaptureJob {
  id: string
  tabId: number
  windowId: number
  url: string
  preferChinese: boolean
  startedAt: number
  controller: AbortController
  pending?: Promise<OcrResult>
}

// 临时授权仅绑定本次截图的顶层文档；后台休眠时不保留像素或识别内容。
const editorKey = (tabId: number) => 'px_ocr_editor_' + tabId

export async function isScreenshotEditor(id: string, sender: chrome.runtime.MessageSender): Promise<boolean> {
  if (!id || sender.frameId !== 0 || sender.tab?.id === undefined || !sender.documentId) return false
  const key = editorKey(sender.tab.id)
  const entry = (await chrome.storage.session.get(key))[key] as { id: string; documentId: string } | undefined
  return entry?.id === id && entry.documentId === sender.documentId
}

const OFFSCREEN_PAGE = 'ocr/offscreen.html'
const MAX_VIEW_PIXELS = 33_554_432
const MAX_OCR_PIXELS = 5_000_000
let activeJob: CaptureJob | null = null

/** 只接受弹窗命中的活动普通网页，不用截图 API 访问任何受限页。 */
export async function armScreenshot(tabId: number, origin: string, preferChinese: boolean): Promise<{ ok: boolean }> {
  if (!chrome.offscreen) return { ok: false }
  // 已取消的任务仍可能正在关闭离屏页。等它释放后重新核对活动页，不能让旧任务关掉新识别页。
  if (activeJob?.pending) {
    if (!activeJob.controller.signal.aborted) return { ok: false }
    await activeJob.pending
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.url || !/^https?:\/\//.test(tab.url) || tab.id !== tabId || tab.windowId === undefined) {
    return { ok: false }
  }
  if (new URL(tab.url).origin !== origin) return { ok: false }
  // 由工具栏的 activeTab 手势临时注入，不登记站点、不开启普通划词。
  if (!await injectContentScriptIfNeeded(tabId)) return { ok: false }
  if (activeJob?.pending) return { ok: false }
  activeJob?.controller.abort()
  const job: CaptureJob = {
    id: crypto.randomUUID(), tabId, windowId: tab.windowId, url: tab.url,
    preferChinese, startedAt: Date.now(), controller: new AbortController(),
  }
  activeJob = job
  const result = await chrome.tabs.sendMessage(tabId, {
    type: 'px:screenshot-select', id: job.id,
  }).catch(() => null)
  if (result?.ok === true && !job.controller.signal.aborted) return { ok: true }
  if (activeJob === job) activeJob = null
  return { ok: false }
}

/** 标签变化和导航让旧框立即失效，即使用户随后切回也不能用旧框截图。 */
export function watchScreenshotTab(): void {
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (activeJob?.windowId === windowId && activeJob.tabId !== tabId) activeJob.controller.abort()
  })
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'loading') void chrome.storage.session.remove(editorKey(tabId))
    if (activeJob?.tabId === tabId && (change.status === 'loading' || change.url)) {
      activeJob.controller.abort()
    }
  })
  chrome.tabs.onRemoved.addListener((tabId) => {
    void chrome.storage.session.remove(editorKey(tabId))
    if (activeJob?.tabId === tabId) activeJob.controller.abort()
  })
}

export async function cancelScreenshot(id: string, sender: chrome.runtime.MessageSender): Promise<void> {
  if (sender.tab?.id === undefined || sender.frameId !== 0) return
  if (activeJob?.id === id && activeJob.tabId === sender.tab.id) {
    activeJob.controller.abort()
    if (!activeJob.pending) activeJob = null
  }
  if (await isScreenshotEditor(id, sender)) await chrome.storage.session.remove(editorKey(sender.tab.id))
}

async function stillVisible(
  job: CaptureJob, viewport: ScreenshotViewport, documentId: string,
): Promise<boolean> {
  if (job.controller.signal.aborted || activeJob !== job) return false
  const [tab] = await chrome.tabs.query({ active: true, windowId: job.windowId })
  if (tab?.id !== job.tabId || tab.url !== job.url) return false
  const reply = (await chrome.tabs.sendMessage(job.tabId, {
    type: 'px:screenshot-viewport', id: job.id,
  }, { documentId }).catch(() => null)) as { viewport?: ScreenshotViewport } | null
  return !job.controller.signal.aborted && Boolean(reply?.viewport && sameScreenshotViewport(viewport, reply.viewport))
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

/** 本地识别在成功、超时或取消后统一回收。仅关闭本次成功创建或已核实归属的离屏页。 */
async function recognizeLocally(crop: string, preferChinese: boolean, signal: AbortSignal): Promise<OcrResult> {
  const api = chrome.offscreen
  if (!api) return { kind: 'recognition-failed' }
  let timer: number | undefined
  let owned = false
  let interrupted: (() => void) | undefined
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
    owned = true
    if (signal.aborted) return { kind: 'capture-failed' }
    const stop = new Promise<OcrResult>((resolve) => {
      interrupted = () => resolve({ kind: 'capture-failed' })
      signal.addEventListener('abort', interrupted, { once: true })
      timer = self.setTimeout(() => resolve({ kind: 'recognition-failed' }), 25_000)
    })
    const result = await Promise.race([chrome.runtime.sendMessage({ type: 'ocr:recognize', crop, preferChinese }), stop])
    if (result?.kind === 'text' && typeof result.text === 'string') return { kind: 'text', text: result.text }
    return result?.kind === 'empty' ? { kind: 'empty' } : { kind: 'recognition-failed' }
  } catch {
    return { kind: 'recognition-failed' }
  } finally {
    clearTimeout(timer)
    if (interrupted) signal.removeEventListener('abort', interrupted)
    // 取消时无需等到模型处理完毕，关闭离屏页会回收专用 worker 和裁后图像。
    if (owned) await api.closeDocument().catch(() => {})
  }
}

export async function captureAndRecognize(
  id: string, rect: ScreenshotRect, viewport: ScreenshotViewport, sender: chrome.runtime.MessageSender,
): Promise<OcrResult> {
  const job = activeJob
  const documentId = sender.documentId
  if (!job || job.controller.signal.aborted || job.pending || job.id !== id || !documentId || sender.frameId !== 0 ||
      job.tabId !== sender.tab?.id || job.url !== sender.url || Date.now() - job.startedAt > 60_000) {
    return { kind: 'capture-failed' }
  }
  job.pending = captureJob(job, rect, viewport, documentId)
  try {
    return await job.pending
  } finally {
    if (activeJob === job) activeJob = null
  }
}

/** 仅处理通过顶层文档校验的任务；任务结束前不得交出识别页的使用权。 */
async function captureJob(
  job: CaptureJob, rect: ScreenshotRect, viewport: ScreenshotViewport, documentId: string,
): Promise<OcrResult> {
  const { id } = job
  try {
    if (!rect || !viewport || !validArea(rect, viewport) || !await stillVisible(job, viewport, documentId)) {
      return { kind: 'capture-failed' }
    }
    const raw = await chrome.tabs.captureVisibleTab(job.windowId, { format: 'png' })
    if (!await stillVisible(job, viewport, documentId)) return { kind: 'capture-failed' }
    const crop = await cropScreenshot(raw, rect, viewport)
    if (job.controller.signal.aborted) return { kind: 'capture-failed' }
    // 在截屏和裁剪都完成后才显示识别状态，避免把浮窗截进图像。
    await chrome.tabs.sendMessage(job.tabId, {
      type: 'px:screenshot-reading', id,
    }, { documentId }).catch(() => null)
    if (job.controller.signal.aborted) return { kind: 'capture-failed' }
    const recognized = await recognizeLocally(crop, job.preferChinese, job.controller.signal)
    if (job.controller.signal.aborted) return { kind: 'capture-failed' }
    await chrome.storage.session.set({ [editorKey(job.tabId)]: { id, documentId } })
    // 若在写入编辑授权期间取消，立即清除本次临时授权，不能让它留到下次框选。
    if (job.controller.signal.aborted) {
      await chrome.storage.session.remove(editorKey(job.tabId))
      return { kind: 'capture-failed' }
    }
    return recognized
  } catch {
    return { kind: 'capture-failed' }
  }
}
