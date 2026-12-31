import type { OcrResult } from '../shared/screenshot.js'

interface OcrWorker {
  recognize(image: Uint8Array): Promise<{ data: { text: string } }>
  terminate(): Promise<unknown>
}

async function recognize(crop: string, preferChinese: boolean): Promise<OcrResult> {
  let worker: OcrWorker | undefined
  try {
    const { default: engine } = await import(chrome.runtime.getURL('ocr/tesseract.esm.min.js')) as {
      default: {
        createWorker(languages: string[], mode: number, options: Record<string, unknown>): Promise<OcrWorker>
      }
    }
    // 简中优先减少汉字间误插空格，仍只识别一次。自动检测与其他语言保持原有优先级。
    const languages = preferChinese ? ['chi_sim', 'eng'] : ['eng', 'chi_sim']
    worker = await engine.createWorker(languages, 1, {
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
  void recognize(message.crop, message.preferChinese === true).then(reply, () => reply({ kind: 'recognition-failed' }))
  return true
})
