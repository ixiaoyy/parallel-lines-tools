/** 一个入口，不加截图页；失败仅提示可采取的下一步。 */
export function renderScreenshotEntry(onScreenshot: () => Promise<void>, error: string): HTMLElement {
  const entry = document.createElement('div')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'px-menu-row px-screenshot-entry'
  button.innerHTML = '<span>截图翻译</span>'
  button.addEventListener('click', async (event) => {
    if (!event.isTrusted) return
    button.disabled = true
    try { await onScreenshot() } finally { button.disabled = false }
  })
  entry.append(button)
  if (error) {
    const message = document.createElement('p')
    message.className = 'px-err-inline'
    message.setAttribute('role', 'status')
    message.textContent = error
    entry.append(message)
  }
  return entry
}
