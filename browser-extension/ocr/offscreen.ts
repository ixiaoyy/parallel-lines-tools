import type { OcrResult } from '../shared/screenshot.js'

interface OcrWorker {
  recognize(image: Uint8Array): Promise<{ data: { text: string } }>
  terminate(): Promise<unknown>
}

async function recognize(crop: string): Promise<OcrResult> {
  let worker: OcrWorker | undefined
  try {
    const { default: engine } = await import(chrome.runtime.getURL('ocr/tesseract.esm.min.js')) as {
      default: {
        createWorker(languages: string[], mode: number, options: Record<string, unknown>): Promise<OcrWorker>
      }
    }
    worker = await engine.createWorker(['eng', 'chi_sim'], 1, {
      workerPath: chrome.runtime.getURL('ocr/worker.min.js'),
      corePath: chrome.runtime.getURL('ocr'),
      langPath: chrome.runtime.getURL('ocr/models'),
      gzip: false,
      workerBlobURL: false,
      cacheMethod: 'none',
    })
    const pixels = Uint8Array.from(atob(crop), (value) => value.charCodeAt(0))
    const { data } = await worker.recognize(pixels)
    const text = data.text.trim()
    return text ? { kind: 'text', text } : { kind: 'empty' }
  } catch {
    return { kind: 'recognition-failed' }
  } finally {
    await worker?.terminate()
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || message?.type !== 'ocr:recognize' ||
      typeof message.crop !== 'string') return
  // 图像不离开 OCR 进程，只把纯文本或失败状态交回扩展。
  void recognize(message.crop).then(reply, () => reply({ kind: 'recognition-failed' }))
  return true
})
