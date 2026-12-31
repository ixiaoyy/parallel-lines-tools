import { capture, type Mode, type Snapshot } from '../capture.js'
import { materialFor, names, notices, type Material, type Target, type Failure } from '../material.js'
import { ICON_BACK, ICON_CLOSE } from '../shared/icons.js'

export interface CaptureViewProps {
  onBack: () => void
  onClose: () => void
}

/** 完整保留既有 B4 网页采集入口，不与翻译流程耦合。 */
export function renderCaptureView(root: HTMLElement, props: CaptureViewProps): void {
  root.replaceChildren()

  const head = document.createElement('header')
  head.className = 'px-head'
  const backBtn = document.createElement('button')
  backBtn.type = 'button'
  backBtn.className = 'px-head-back'
  backBtn.setAttribute('aria-label', '返回翻译')
  backBtn.innerHTML = ICON_BACK
  backBtn.addEventListener('click', props.onBack)

  const title = document.createElement('h1')
  title.className = 'px-head-title'
  title.textContent = '网页采集'

  const targetBadge = document.createElement('span')
  targetBadge.style.marginLeft = 'auto'
  targetBadge.style.fontSize = '12px'
  targetBadge.style.color = '#566980'
  targetBadge.textContent = '平行线'

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'px-head-close'
  closeBtn.style.marginLeft = '6px'
  closeBtn.setAttribute('aria-label', '关闭弹窗')
  closeBtn.innerHTML = ICON_CLOSE
  closeBtn.addEventListener('click', props.onClose)

  head.append(backBtn, title, targetBadge, closeBtn)

  const body = document.createElement('main')
  body.className = 'px-body'

  const statusEl = document.createElement('p')
  statusEl.className = 'px-helper-copy'
  statusEl.textContent = '正在连接接收草稿…'

  const guideEl = document.createElement('section')
  guideEl.hidden = true
  guideEl.style.textAlign = 'center'
  guideEl.innerHTML = `
    <h2 style="font-size:16px;margin-bottom:8px;">先选择接收草稿</h2>
    <p id="cap-guide-note" class="px-helper-copy" style="margin-bottom:14px;"></p>
    <div style="display:flex;justify-content:center;gap:16px;font-size:13px;">
      <a href="https://pingxingxian.space/desk/" target="_blank" rel="noopener noreferrer">打开工作台 ↗</a>
      <a href="https://tools.pingxingxian.space/?view=files" target="_blank" rel="noopener noreferrer">打开文件处理中心 ↗</a>
    </div>
  `

  const editorEl = document.createElement('section')
  editorEl.hidden = true
  editorEl.style.display = 'flex'
  editorEl.style.flexDirection = 'column'
  editorEl.style.gap = '10px'
  editorEl.innerHTML = `
    <div>
      <div id="cap-host" style="font-size:12px;color:#566980;"></div>
      <div id="cap-title" style="font-size:15px;font-weight:650;"></div>
    </div>
    <nav class="cap-nav" aria-label="材料范围">
      <button type="button" data-mode="selection">选区</button>
      <button type="button" data-mode="article">正文</button>
      <button type="button" data-mode="table">表格</button>
      <button type="button" data-mode="list">列表</button>
    </nav>
    <div id="cap-options" hidden style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <select id="cap-index" class="px-select" style="text-align:left;"></select>
      <label id="cap-header-opt" style="display:flex;align-items:center;gap:5px;font-size:13px;">
        <input id="cap-titles" type="checkbox">首行作表头
      </label>
    </div>
    <div id="cap-preview" class="cap-preview" tabindex="0"></div>
    <div style="display:flex;justify-content:space-between;font-size:12px;color:#566980;">
      <span id="cap-summary"></span><span id="cap-format"></span>
    </div>
    <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#465B75;">
      <input id="cap-cite" type="checkbox">附上来源网址（不含查询参数和片段）
    </label>
    <button type="button" id="cap-add" class="px-btn-primary" disabled>添加到草稿</button>
  `

  const doneEl = document.createElement('section')
  doneEl.hidden = true
  doneEl.style.textAlign = 'center'
  doneEl.innerHTML = `
    <h2 style="font-size:16px;margin-bottom:8px;">已添加到草稿</h2>
    <p id="cap-receipt" class="px-helper-copy" style="margin-bottom:14px;"></p>
    <button type="button" id="cap-next" class="px-btn-primary">继续浏览</button>
  `

  body.append(guideEl, editorEl, doneEl, statusEl)
  root.append(head, body)

  const delivery = crypto.randomUUID()
  let target: Target | undefined
  let tabId = 0
  let documentId: string | undefined
  let source: Snapshot | undefined
  let approved: Material | undefined
  let finished = false
  let serial = 0

  const addBtn = editorEl.querySelector<HTMLButtonElement>('#cap-add')!
  const titlesInput = editorEl.querySelector<HTMLInputElement>('#cap-titles')!
  const citeInput = editorEl.querySelector<HTMLInputElement>('#cap-cite')!
  const indexSelect = editorEl.querySelector<HTMLSelectElement>('#cap-index')!
  const modeButtons = Array.from(editorEl.querySelectorAll<HTMLButtonElement>('button[data-mode]'))

  function showInactive(reason: Failure) {
    editorEl.hidden = true
    guideEl.hidden = false
    guideEl.querySelector('#cap-guide-note')!.textContent = notices[reason]
    statusEl.textContent = ''
  }

  function drawPreview() {
    if (!source || finished) return
    const area = editorEl.querySelector('#cap-preview')!
    area.replaceChildren()
    const result = materialFor(source, titlesInput.checked, citeInput.checked, delivery)
    addBtn.disabled = true
    approved = undefined
    if (typeof result === 'string') {
      const pre = document.createElement('pre')
      pre.textContent = notices[result]
      area.append(pre)
      return
    }
    const { material, grid } = result
    if (grid) {
      const table = document.createElement('table')
      for (const [idx, row] of grid.entries()) {
        const tr = table.insertRow()
        for (const cell of row) {
          const td = document.createElement(idx === 0 ? 'th' : 'td')
          td.textContent = cell
          tr.append(td)
        }
      }
      area.append(table)
      editorEl.querySelector('#cap-summary')!.textContent = `${grid.length - 1} 行数据 · ${grid[0].length} 列`
    } else {
      const pre = document.createElement('pre')
      pre.textContent = material.content
      area.append(pre)
      editorEl.querySelector('#cap-summary')!.textContent = `${material.content.length.toLocaleString('zh-CN')} 字符`
    }
    editorEl.querySelector('#cap-format')!.textContent = grid ? 'CSV 表格' : 'TXT 文本'
    approved = material
    addBtn.disabled = false
    statusEl.textContent = ''
  }

  async function read(mode: Mode, number = 0, initial = false) {
    const turn = ++serial
    approved = undefined
    source = undefined
    addBtn.disabled = true
    modeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)))
    statusEl.textContent = '正在读取…'
    try {
      const [response] = await chrome.scripting.executeScript({
        target: documentId ? { tabId, documentIds: [documentId] } : { tabId },
        func: capture,
        args: [mode, number],
      })
      if (turn !== serial || finished) return
      if (!response?.result || !response.documentId) throw new Error('blocked')
      documentId = response.documentId
      const page = response.result
      if (initial && !page.text && !page.overflow) return void read('article')
      source = page
      editorEl.hidden = false
      editorEl.querySelector('#cap-title')!.textContent = page.title || page.host
      editorEl.querySelector('#cap-host')!.textContent = page.host
      const opts = editorEl.querySelector<HTMLElement>('#cap-options')!
      opts.hidden = (mode !== 'table' && mode !== 'list') || !page.count
      editorEl.querySelector<HTMLElement>('#cap-header-opt')!.hidden = mode !== 'table'
      titlesInput.checked = page.header
      citeInput.checked = false
      indexSelect.replaceChildren()
      for (let n = 0; n < page.count; n++) {
        indexSelect.add(new Option(`${names[mode]} ${n + 1} / ${page.count}`, String(n)))
      }
      indexSelect.value = String(number)
      drawPreview()
    } catch {
      if (turn !== serial || finished) return
      editorEl.hidden = true
      statusEl.textContent = notices.blocked
    }
  }

  async function deliver() {
    if (!target || !approved || finished) return
    if (target.until <= Date.now()) return showInactive('expired')
    finished = true
    addBtn.disabled = true
    statusEl.textContent = '正在添加…'
    const result = await chrome.runtime
      .sendMessage({ type: 'deliver', session: target.session, id: delivery, material: approved })
      .catch(() => ({ status: 'unknown' }))
    if (result?.status === 'expired') return showInactive('expired')
    if (result?.status !== 'ok') {
      statusEl.textContent = notices.unknown
      return
    }
    editorEl.hidden = true
    doneEl.hidden = false
    doneEl.querySelector('#cap-receipt')!.textContent = `${approved.name} · 可继续在其他页面添加材料。`
    statusEl.textContent = ''
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => void read(btn.dataset.mode as Mode))
  }
  indexSelect.addEventListener('change', () => {
    if (source) void read(source.mode, Number(indexSelect.value))
  })
  titlesInput.addEventListener('change', drawPreview)
  citeInput.addEventListener('change', drawPreview)
  addBtn.addEventListener('click', () => void deliver())
  doneEl.querySelector('#cap-next')!.addEventListener('click', props.onClose)

  void (async () => {
    try {
      const result = await chrome.runtime.sendMessage({ type: 'target' })
      if (result?.status !== 'ok' || !result.target) {
        showInactive(result?.status === 'expired' ? 'expired' : 'missing')
        return
      }
      target = result.target as Target
      targetBadge.textContent = `${target.destination} · ${target.session.slice(0, 4).toUpperCase()}`
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) {
        statusEl.textContent = notices.blocked
        return
      }
      tabId = tab.id
      await read('selection', 0, true)
    } catch {
      statusEl.textContent = notices.blocked
    }
  })()
}
