import { SCAN } from '../shared/reading-icons.js'

/** 快捷操作只允许用户主动发起；受限页由调用方说明原因。 */
export function renderScreenshotEntry(onScreenshot: () => Promise<void>): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'px-screenshot-entry'
  button.innerHTML = `<span class="home-glyph">${SCAN}</span>截图翻译`
  button.addEventListener('click', async (event) => {
    if (!event.isTrusted || button.disabled) return
    button.disabled = true
    try { await onScreenshot() } finally { button.disabled = false }
  })
  return button
}
