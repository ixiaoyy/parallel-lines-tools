import {
  ICON_BACK,
  ICON_CLOSE,
  ICON_EYE,
  ICON_EYE_OFF,
  ICON_GLOBE,
  ICON_KEY,
  ICON_LOCK,
  ICON_SHIELD,
  ICON_SPARKLE,
  ICON_USER,
} from '../shared/icons.js'
import { TARGET_LANGUAGES } from '../shared/languages.js'
import { extractByokHost, normalizeByokOriginPattern } from '../shared/messages.js'
import { extractOriginSafe } from '../shared/storage.js'
import { PROVIDER_LABELS } from '../shared/providers.js'
import type {
  ProviderMode,
  SiteRuntimeState,
  ThemePreference,
  TranslateSettings,
} from '../shared/types.js'

export interface SettingsViewProps {
  state: SiteRuntimeState
  canUseSite: boolean
  initialTab?: ProviderMode
  onBack: () => void
  onClose: () => void
  onToggleSite: (enabled: boolean) => Promise<void>
  onSaveSettings: (
    patch: Partial<TranslateSettings>,
    apiKey?: string,
    clearApiKey?: boolean,
  ) => Promise<void>
  onPlatformLogin: () => Promise<{ ok: boolean; cancelled?: boolean; message?: string }>
  onPlatformLogout: () => Promise<{ serverRevoked: boolean; localCleared: boolean }>
}

/** 切换翻译服务。只查看设置不会改变当前服务。 */
export function renderSettingsView(root: HTMLElement, props: SettingsViewProps): void {
  let activeTab: ProviderMode = props.initialTab ?? props.state.provider
  let baseUrl = props.state.byok.baseUrl
  let model = props.state.byok.model
  let apiKeyInput = ''
  let showKey = false
  let feedback: { kind: 'error' | 'info' | 'ok'; text: string } | null = null

  function draw(): void {
    root.replaceChildren()

    const head = document.createElement('header')
    head.className = 'px-head'
    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.className = 'px-head-back'
    backBtn.setAttribute('aria-label', '返回')
    backBtn.innerHTML = ICON_BACK
    backBtn.addEventListener('click', props.onBack)

    const title = document.createElement('h1')
    title.className = 'px-head-title'
    title.textContent = '翻译设置'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'px-head-close'
    closeBtn.setAttribute('aria-label', '关闭弹窗')
    closeBtn.innerHTML = ICON_CLOSE
    closeBtn.addEventListener('click', props.onClose)

    head.append(backBtn, title, closeBtn)

    const body = document.createElement('main')
    body.className = 'px-body px-settings'

    // 上方标签只切换配置面板，确认后才正式启用该服务。
    const segment = document.createElement('div')
    segment.className = 'px-segment'
    segment.setAttribute('role', 'tablist')
    const tabNative = document.createElement('button')
    tabNative.type = 'button'
    tabNative.setAttribute('role', 'tab')
    tabNative.setAttribute('aria-selected', String(activeTab === 'native'))
    tabNative.innerHTML = `${ICON_GLOBE}<span>${PROVIDER_LABELS.native}</span>`
    tabNative.addEventListener('click', () => {
      activeTab = 'native'
      feedback = null
      draw()
    })

    const tabPlatform = document.createElement('button')
    tabPlatform.type = 'button'
    tabPlatform.setAttribute('role', 'tab')
    tabPlatform.setAttribute('aria-selected', String(activeTab === 'platform'))
    tabPlatform.innerHTML = `${ICON_SPARKLE}<span>平行线 AI</span>`
    tabPlatform.addEventListener('click', () => {
      activeTab = 'platform'
      feedback = null
      draw()
    })

    const tabByok = document.createElement('button')
    tabByok.type = 'button'
    tabByok.setAttribute('role', 'tab')
    tabByok.setAttribute('aria-selected', String(activeTab === 'byok'))
    tabByok.innerHTML = `${ICON_KEY}<span>自有 API</span>`
    tabByok.addEventListener('click', () => {
      activeTab = 'byok'
      feedback = null
      draw()
    })

    segment.append(tabNative, tabPlatform, tabByok)
    body.append(segment)

    if (activeTab === 'native') {
      renderNativeTab(body)
    } else if (activeTab === 'platform') {
      renderPlatformTab(body)
    } else {
      renderByokTab(body)
    }

    root.append(head, body)
  }

  function renderNativeTab(body: HTMLElement): void {
    const title = document.createElement('h2')
    title.className = 'px-onboard-title'
    title.textContent = '在浏览器内翻译'
    const desc = document.createElement('p')
    desc.className = 'px-helper-copy'
    desc.textContent = '使用 Chrome 或 Edge 的内置引擎。不用登录或配置密钥，原文不上传，不扣额度。'
    const notice = document.createElement('div')
    notice.className = 'px-notice-box'
    notice.innerHTML = `${ICON_LOCK}<span>首次使用某组语言时，浏览器可能需要下载语言包。不会自动改用 AI 服务。</span>`
    const use = document.createElement('button')
    use.type = 'button'
    use.className = 'px-btn-primary'
    use.textContent = props.state.provider === 'native' ? '完成' : '使用本机翻译'
    use.addEventListener('click', async () => {
      use.disabled = true
      await props.onSaveSettings({ provider: 'native', onboardingDone: true })
      props.onBack()
    })
    body.append(title, desc, ...renderCommonSettings(), notice, use)
  }

  function renderPlatformTab(body: HTMLElement): void {
    const accountCard = document.createElement('div')
    accountCard.className = 'px-account-card'
    const avatar = document.createElement('div')
    avatar.className = 'px-avatar'
    avatar.innerHTML = ICON_USER

    const info = document.createElement('div')
    const nameEl = document.createElement('div')
    nameEl.className = 'px-account-name'
    const subEl = document.createElement('div')
    subEl.className = 'px-account-sub'

    if (props.state.account) {
      nameEl.textContent = props.state.account.displayName
      subEl.textContent = '平台 AI 使用本人额度 · 切换账号请先退出'
      info.append(nameEl, subEl)
      const logoutBtn = document.createElement('button')
      logoutBtn.type = 'button'
      logoutBtn.className = 'px-text-link px-account-action'
      logoutBtn.textContent = '退出登录'
      logoutBtn.addEventListener('click', async () => {
        logoutBtn.disabled = true
        const res = await props.onPlatformLogout()
        // 本机清除和服务端撤销分别确认，失败时不能继续显示已退出账号。
        if (res.localCleared) {
          props.state.account = null
          if (props.state.provider === 'platform') props.state.identityScope = null
        }
        feedback = !res.localCleared
          ? { kind: 'error', text: '扩展服务暂未响应，请稍后重试。' }
          : res.serverRevoked ? null
          : { kind: 'info', text: '已在本机退出，暂未确认服务器是否已撤销授权。' }
        draw()
      })
      accountCard.append(avatar, info, logoutBtn)
    } else {
      nameEl.textContent = '未登录平行线'
      subEl.textContent = '一次登录可用已配置的云引擎和平台 AI'
      info.append(nameEl, subEl)
      const loginBtn = document.createElement('button')
      loginBtn.type = 'button'
      loginBtn.className = 'px-text-link px-account-action'
      loginBtn.textContent = '登录平行线'
      loginBtn.addEventListener('click', async () => {
        loginBtn.disabled = true
        const res = await props.onPlatformLogin()
        if (!res.ok) {
          // 主动取消不弹红色错误提示，仅展示柔和提示
          feedback = {
            kind: res.cancelled ? 'info' : 'error',
            text: res.message || '登录已失效，请重新登录。',
          }
          draw()
        }
      })
      accountCard.append(avatar, info, loginBtn)
    }
    body.append(accountCard)

    if (feedback && activeTab === 'platform') {
      const fb = document.createElement('div')
      fb.className =
        feedback.kind === 'error'
          ? 'px-err-inline'
          : feedback.kind === 'info'
            ? 'px-notice-box'
            : 'px-ok-inline'
      fb.textContent = feedback.text
      body.append(fb)
    }

    // 翻译模型 & 费用来源
    const modelRow = document.createElement('div')
    modelRow.className = 'px-setting-row'
    modelRow.innerHTML = `<span class="px-setting-label">翻译模型</span><span class="px-setting-val"></span>`
    modelRow.lastElementChild!.textContent = props.state.account?.defaultModel || '平台默认模型'

    const feeRow = document.createElement('div')
    feeRow.className = 'px-setting-row'
    feeRow.innerHTML = `<span class="px-setting-label">费用来源</span><span class="px-setting-val">本人 AI 额度</span>`

    const notice = document.createElement('div')
    notice.className = 'px-notice-box'
    notice.innerHTML = `${ICON_SHIELD}<span>点击「AI 翻译」或「AI 查词」时才发送选区。字幕翻译需单独开启。</span>`

    const doneBtn = document.createElement('button')
    doneBtn.type = 'button'
    doneBtn.className = 'px-btn-primary'
    doneBtn.textContent = props.state.provider === 'platform' ? '完成' : '使用平行线 AI'
    doneBtn.disabled = props.state.provider !== 'platform' && !props.state.account
    doneBtn.addEventListener('click', async () => {
      await props.onSaveSettings({ provider: 'platform', onboardingDone: true })
      props.onBack()
    })

    body.append(...renderCommonSettings(), modelRow, feeRow, notice, doneBtn)
  }

  /** 本机与平行线 AI 共用网站开关、目标语言和外观。 */
  function renderCommonSettings(): HTMLElement[] {
    const siteRow = document.createElement('div')
    siteRow.className = 'px-setting-row'
    const siteLabel = document.createElement('span')
    siteLabel.className = 'px-setting-label'
    siteLabel.textContent = '当前网站'
    const siteRight = document.createElement('div')
    siteRight.className = 'px-setting-val'
    const siteText = document.createElement('span')
    siteText.textContent = props.state.siteEnabled ? '已启用' : '未启用'
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'px-switch'
    toggle.setAttribute('role', 'switch')
    toggle.setAttribute('aria-checked', String(props.state.siteEnabled))
    toggle.disabled = !props.canUseSite
    toggle.addEventListener('click', () => void props.onToggleSite(!props.state.siteEnabled))
    siteRight.append(siteText, toggle)
    siteRow.append(siteLabel, siteRight)

    // 默认译成
    const langRow = document.createElement('div')
    langRow.className = 'px-setting-row'
    langRow.innerHTML = `<span class="px-setting-label">默认译成</span>`
    const langSelect = document.createElement('select')
    langSelect.className = 'px-select'
    langSelect.setAttribute('aria-label', '默认译成')
    for (const opt of TARGET_LANGUAGES) {
      langSelect.add(new Option(opt.label, opt.code))
    }
    langSelect.value = props.state.targetLang
    langSelect.addEventListener('change', () => {
      void props.onSaveSettings({ targetLang: langSelect.value })
    })
    langRow.append(langSelect)

    // 外观模式
    const themeRow = document.createElement('div')
    themeRow.className = 'px-setting-row'
    themeRow.innerHTML = `<span class="px-setting-label">浮层外观</span>`
    const themeSelect = document.createElement('select')
    themeSelect.className = 'px-select'
    themeSelect.setAttribute('aria-label', '浮层外观')
    themeSelect.add(new Option('跟随网页', 'auto'))
    themeSelect.add(new Option('浅色', 'light'))
    themeSelect.add(new Option('深色', 'dark'))
    themeSelect.value = props.state.theme
    themeSelect.addEventListener('change', () => {
      void props.onSaveSettings({ theme: themeSelect.value as ThemePreference })
    })
    themeRow.append(themeSelect)

    return [siteRow, langRow, themeRow]
  }

  function renderByokTab(body: HTMLElement): void {
    const sub = document.createElement('p')
    sub.className = 'px-helper-copy'
    sub.textContent = '兼容 OpenAI Chat Completions 格式'

    const urlField = document.createElement('div')
    urlField.className = 'px-field'
    urlField.innerHTML = `<label for="px-byok-url">API 基础地址</label>`
    const urlInput = document.createElement('input')
    urlInput.id = 'px-byok-url'
    urlInput.className = 'px-input'
    urlInput.type = 'url'
    urlInput.placeholder = 'https://api.example.com/v1'
    urlInput.value = baseUrl
    urlInput.addEventListener('input', () => {
      // 已输入但尚未保存的密钥也不能跟随域名变化，更不能沿用旧域名的占位提示。
      if (extractOriginSafe(baseUrl) !== extractOriginSafe(urlInput.value)) {
        apiKeyInput = ''
        keyInput.value = ''
      }
      baseUrl = urlInput.value
      refreshKeyHint()
      updateBillingHint()
    })
    urlField.append(urlInput)

    const modelField = document.createElement('div')
    modelField.className = 'px-field'
    modelField.innerHTML = `<label for="px-byok-model">模型 ID</label>`
    const modelInput = document.createElement('input')
    modelInput.id = 'px-byok-model'
    modelInput.className = 'px-input'
    modelInput.type = 'text'
    modelInput.placeholder = 'translate-small'
    modelInput.value = model
    modelInput.addEventListener('input', () => {
      model = modelInput.value
    })
    modelField.append(modelInput)

    const keyField = document.createElement('div')
    keyField.className = 'px-field'
    keyField.innerHTML = `<label for="px-byok-key">API Key</label>`
    const keyWrap = document.createElement('div')
    keyWrap.className = 'px-input-wrap'
    const keyInput = document.createElement('input')
    keyInput.id = 'px-byok-key'
    keyInput.className = 'px-input with-eye'
    keyInput.type = showKey ? 'text' : 'password'
    keyInput.autocomplete = 'off'
    function refreshKeyHint() {
      const origin = extractOriginSafe(baseUrl)
      keyInput.placeholder = props.state.byok.hasKey && origin && props.state.byok.boundOrigin === origin
        ? '本次浏览器会话已保存密钥（留空保持不变）'
        : '输入你的 API Key'
    }
    refreshKeyHint()
    keyInput.value = apiKeyInput
    keyInput.addEventListener('input', () => {
      apiKeyInput = keyInput.value
    })

    const eyeBtn = document.createElement('button')
    eyeBtn.type = 'button'
    eyeBtn.className = 'px-eye-btn'
    eyeBtn.setAttribute('aria-label', showKey ? '隐藏密钥' : '显示密钥')
    eyeBtn.innerHTML = showKey ? ICON_EYE_OFF : ICON_EYE
    eyeBtn.addEventListener('click', () => {
      showKey = !showKey
      keyInput.type = showKey ? 'text' : 'password'
      eyeBtn.setAttribute('aria-label', showKey ? '隐藏密钥' : '显示密钥')
      eyeBtn.innerHTML = showKey ? ICON_EYE_OFF : ICON_EYE
    })
    keyWrap.append(keyInput, eyeBtn)
    keyField.append(keyWrap)

    const sessionHint = document.createElement('div')
    sessionHint.className = 'px-hint-inline'
    sessionHint.innerHTML = `${ICON_LOCK}<span>密钥仅在本次浏览器会话中保留</span>`

    const billingHint = document.createElement('p')
    billingHint.className = 'px-helper-copy'
    function updateBillingHint() {
      const host = extractByokHost(baseUrl) || '你配置的服务域名'
      billingHint.textContent = `选区直发 ${host}。由服务商计费，不扣平行线额度。`
    }
    updateBillingHint()

    body.append(sub, urlField, modelField, keyField, sessionHint, billingHint)

    if (feedback) {
      const fb = document.createElement('div')
      fb.className = feedback.kind === 'error' ? 'px-err-inline' : 'px-ok-inline'
      fb.textContent = feedback.text
      body.append(fb)
    }

    const saveBtn = document.createElement('button')
    saveBtn.type = 'button'
    saveBtn.className = 'px-btn-primary'
    saveBtn.textContent = '保存并使用'
    saveBtn.addEventListener('click', async () => {
      // 仅做本机格式校验，绝不偷发连接测试！
      const pattern = normalizeByokOriginPattern(baseUrl)
      if (!pattern) {
        feedback = { kind: 'error', text: '请输入有效的 HTTPS API 基础地址（例如 https://api.example.com/v1）。' }
        draw()
        return
      }
      if (!model.trim()) {
        feedback = { kind: 'error', text: '请输入模型 ID。' }
        draw()
        return
      }
      const targetOrigin = extractOriginSafe(baseUrl)
      const keyReusable = Boolean(
        props.state.byok.hasKey && targetOrigin && props.state.byok.boundOrigin === targetOrigin,
      )
      if (!apiKeyInput.trim() && !keyReusable) {
        feedback = { kind: 'error', text: '请输入 API Key（仅保留在本次浏览器会话中）。' }
        draw()
        return
      }
      // 按实际目标来源申请权限
      const snapshot = { baseUrl: baseUrl.trim(), model: model.trim(), key: apiKeyInput.trim() }
      saveBtn.disabled = true
      const granted = await chrome.permissions.request({ origins: [pattern] }).catch(() => false)
      saveBtn.disabled = false
      if (!saveBtn.isConnected || baseUrl.trim() !== snapshot.baseUrl ||
          model.trim() !== snapshot.model || apiKeyInput.trim() !== snapshot.key) return
      if (!granted) {
        feedback = { kind: 'error', text: '需要允许访问该 API 域名后才能使用自有 API。' }
        draw()
        return
      }
      await props.onSaveSettings(
        {
          provider: 'byok',
          onboardingDone: true,
          byok: { baseUrl: baseUrl.trim(), model: model.trim() },
        },
        apiKeyInput.trim() ? apiKeyInput.trim() : undefined,
      )
      props.onBack()
    })

    body.append(saveBtn)
  }

  draw()
}
