import type {
  ContentProbeResponse,
  ContentSessionResponse,
} from '../shared/messages.js'
import { protectPress } from '../shared/interaction.js'
import { cloudAuthScope, vocabProvider } from '../shared/providers.js'
import { SESSION_PLATFORM_ACCOUNT, resolveIdentityScope } from '../shared/storage.js'
import { notices } from '../material.js'
import { SCREENSHOT_FAILED } from '../shared/screenshot.js'
import type {
  PlatformAccount,
  ProviderMode,
  SiteRuntimeState,
  SubtitleDisplayMode,
  SubtitleSessionConfig,
  TranslateSettings,
  VideoSubtitleProbe,
  VocabItem,
} from '../shared/types.js'
import { renderCaptureView } from './view-capture.js'
import { renderHomeView } from './view-home.js'
import { renderSettingsView } from './view-settings.js'
import { renderSubtitleView, type SubtitleDraft } from './view-subtitle.js'
import { renderVocabView } from './view-vocab.js'

type Route = 'home' | 'settings' | 'vocab' | 'subtitle' | 'capture'

const app = document.getElementById('app')!
const afterPress = protectPress(app)
let activeTabId: number | undefined
let activeOrigin = ''
let activeHost = ''
let canUseSite = false
let runtimeState: SiteRuntimeState | null = null
let book: ProviderMode = 'native'
let vocabItems: VocabItem[] | null = null
let vocabScope: string | null = null
let vocabRevision = 0
let subtitleDraft: SubtitleDraft | undefined
let videoProbe: VideoSubtitleProbe | null = null
let currentRoute: Route = 'home'
let settingsRevision = 0
let homeSave: Promise<boolean> | undefined
let homeIntent = 0
let settingsInitialTab: ProviderMode | undefined
let actionError = ''
let authorizing = false

async function loadActiveTab(): Promise<void> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true })
  // 受限页面没有可操作的来源，不能改用其他标签的权限或字幕。
  const tab = activeTab
  activeTabId = tab?.id
  if (tab?.url && /^https?:\/\//.test(tab.url)) {
    const parsed = new URL(tab.url)
    activeOrigin = parsed.origin
    activeHost = parsed.host
    canUseSite = true
  } else {
    activeOrigin = ''
    activeHost = ''
    canUseSite = false
  }
}

/** 读取当前站点和账号快照；换号时由调用方核对版本后再采用。 */
async function readSiteState(): Promise<SiteRuntimeState | undefined> {
  const res = await chrome.runtime.sendMessage({
    type: 'px:get-site-state', origin: activeOrigin, host: activeHost,
  }) as { ok?: boolean; state?: SiteRuntimeState }
  return res?.ok ? res.state : undefined
}

async function refreshData(): Promise<void> {
  const revision = settingsRevision
  const state = await readSiteState()
  if (revision !== settingsRevision) return
  if (state) runtimeState = state

  if (canUseSite && activeTabId && runtimeState?.siteEnabled) {
    const probeRes = (await chrome.tabs
      .sendMessage(activeTabId, { type: 'px:probe-video' })
      .catch(() => null)) as ContentProbeResponse | null
    videoProbe = probeRes?.ok ? probeRes.probe : null
  } else {
    videoProbe = null
  }
}

async function toggleSite(enabled: boolean): Promise<boolean> {
  if (!canUseSite || !activeOrigin) return false
  if (enabled) {
    const pattern = `${activeOrigin}/*`
    const granted = await chrome.permissions.request({ origins: [pattern] }).catch(() => false)
    if (!granted) return false
  }
  await chrome.runtime.sendMessage({
    type: 'px:toggle-site',
    origin: activeOrigin,
    host: activeHost,
    enabled,
    tabId: activeTabId,
  })
  await refreshData()
  render()
  return runtimeState?.siteEnabled === enabled
}

async function startScreenshot(): Promise<void> {
  if (!canUseSite || activeTabId === undefined) {
    actionError = notices.blocked
    render()
    return
  }
  actionError = ''
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'px:screenshot-start', tabId: activeTabId, origin: activeOrigin,
      // 只以用户明确指定的原文语言决定本次识别顺序，不按目标语言猜测。
      preferChinese: runtimeState?.sourceLang === 'zh-CN',
    })
    if (result?.ok) {
      window.close()
      return
    }
  } catch {
    // 当前页或权限已变化：不尝试截取其它标签页。
  }
  actionError = SCREENSHOT_FAILED
  render()
}

/** 回读已保存的偏好；只有本次仍为最新并已确认写入时才可接着启动依赖它的操作。 */
async function saveSettings(
  patch: Partial<TranslateSettings>,
  apiKey?: string,
  clearApiKey?: boolean,
): Promise<boolean> {
  const revision = ++settingsRevision
  const reply = await chrome.runtime.sendMessage({
    type: 'px:save-settings',
    settings: patch,
    apiKey,
    clearApiKey,
  })
  // 后台已按顺序保存；旧回包不重画刚输入的偏好，更不能重置正在搜索的生词本。
  if (revision !== settingsRevision) return false
  await refreshData()
  if (revision === settingsRevision && currentRoute === 'home') render()
  return revision === settingsRevision && reply?.ok === true
}

/** 不阻塞连续选择；记录最后一次写入，供紧接着的截图、字幕和设置入口等待。 */
async function applyHome(patch: Partial<TranslateSettings>): Promise<void> {
  ++homeIntent
  const pending = homeSave = saveSettings(patch)
  try { await pending } finally {
    if (homeSave === pending) homeSave = undefined
  }
}

/** 只继续最近一次操作。用户又改了偏好或已离开主面板时，不在其他页面启动截图。 */
async function afterHomeSave(run: () => void | Promise<void>): Promise<void> {
  const intent = ++homeIntent
  if (homeSave && !await homeSave) return
  if (intent === homeIntent && currentRoute === 'home') await run()
}

async function loginPlatform(): Promise<{ ok: boolean; cancelled?: boolean; message?: string }> {
  const res = (await chrome.runtime
    .sendMessage({ type: 'px:platform-login' })
    .catch(() => ({ ok: false, message: '登录已失效，请重新登录。' }))) as {
    ok?: boolean
    cancelled?: boolean
    message?: string
  }
  await refreshData()
  if (res?.ok) {
    render()
    return { ok: true }
  }
  return {
    ok: false,
    cancelled: Boolean(res?.cancelled),
    message: res?.message || '登录已失效，请重新登录。',
  }
}

/** 主面板点锁定项直接授权，不保存该引擎为默认项。 */
async function loginFromHome(): Promise<void> {
  if (authorizing) return
  authorizing = true
  actionError = ''
  try {
    const result = await loginPlatform()
    if (!result.ok && !result.cancelled) {
      actionError = result.message || '登录已失效，请重新登录。'
      render()
    }
  } finally {
    authorizing = false
  }
}

async function logoutPlatform(): Promise<{ serverRevoked: boolean; localCleared: boolean }> {
  const res = (await chrome.runtime
    .sendMessage({ type: 'px:platform-logout' })
    .catch(() => null)) as { serverRevoked?: boolean; localCleared?: boolean } | null
  await refreshData()
  return { serverRevoked: res?.serverRevoked === true, localCleared: res?.localCleared === true }
}

async function startSubtitle(config: SubtitleSessionConfig): Promise<string | null> {
  if (!activeTabId) return '无法连接到当前标签页。'
  const res = (await chrome.tabs
    .sendMessage(activeTabId, { type: 'px:start-subtitle', config })
    .catch(() => null)) as ContentSessionResponse | null
  if (!res?.ok) {
    return res?.error || '开启字幕翻译失败，请确认页面已开启划词权限。'
  }
  await refreshData()
  render()
  return null
}

async function setSubtitleDisplay(mode: SubtitleDisplayMode): Promise<void> {
  if (!activeTabId) return
  await chrome.tabs.sendMessage(activeTabId, { type: 'px:set-subtitle-display', mode }).catch(() => {})
  await refreshData()
}

async function stopSubtitle(): Promise<void> {
  if (!activeTabId) return
  await chrome.tabs.sendMessage(activeTabId, { type: 'px:stop-subtitle' }).catch(() => {})
  await refreshData()
  currentRoute = 'home'
  render()
}

/** 切换词本时立即卸下旧正文和操作，只有最后一次选择才有权重绘列表。 */
async function openBook(provider: ProviderMode): Promise<void> {
  const revision = ++vocabRevision
  currentRoute = 'vocab'
  book = provider
  vocabItems = null
  vocabScope = null
  render()
  const res = await chrome.runtime.sendMessage({ type: 'px:vocab-list', provider })
  if (vocabRevision !== revision || book !== provider || currentRoute !== 'vocab') return
  const expected = resolveIdentityScope(provider, runtimeState?.account ?? null)
  vocabScope = res?.ok && expected === res.identityScope ? expected : null
  vocabItems = vocabScope ? res.items : []
  render()
}

function render(): void {
  afterPress(draw)
}

function draw(): void {
  if (!runtimeState) return
  const close = () => window.close()

  switch (currentRoute) {
    case 'settings':
      renderSettingsView(app, {
        state: runtimeState,
        canUseSite,
        initialTab: settingsInitialTab,
        onBack: () => {
          settingsInitialTab = undefined
          currentRoute = 'home'
          render()
        },
        onClose: close,
        onToggleSite: async (enabled, tab) => {
          settingsInitialTab = tab
          await toggleSite(enabled)
        },
        onSaveSettings: async (patch, key, clear) => {
          await saveSettings(patch, key, clear)
          return runtimeState!
        },
        onPlatformLogin: async () => {
          settingsInitialTab = 'platform'
          return loginPlatform()
        },
        onPlatformLogout: logoutPlatform,
      })
      return

    case 'vocab': {
      const provider = book
      const billingContext = runtimeState.contexts[provider]
      renderVocabView(app, {
        items: vocabItems,
        identityScope: vocabScope,
        provider, signedIn: Boolean(runtimeState.account),
        onBook: openBook,
        onBack: () => {
          currentRoute = 'home'
          render()
        },
        onClose: close,
        onRemove: async (id) => {
          const res = (await chrome.runtime.sendMessage({ type: 'px:vocab-remove', id, provider, billingContext })) as {
            ok?: boolean
            removed?: VocabItem | null
          }
          return res?.removed ?? null
        },
        onRestore: async (item) => {
          const res = (await chrome.runtime.sendMessage({ type: 'px:vocab-restore', item, provider })) as {
            ok?: boolean
          }
          return Boolean(res?.ok)
        },
      })
      return
    }

    case 'subtitle':
      renderSubtitleView(app, {
        state: runtimeState,
        canUseSite,
        probe: videoProbe,
        draft: subtitleDraft,
        onRefresh: async draft => {
          subtitleDraft = draft
          if (!runtimeState?.siteEnabled && canUseSite) {
            await toggleSite(true)
          } else {
            await refreshData()
            // 离开字幕面板后，迟到的检测结果不能重置其他页面的输入。
            if (currentRoute === 'subtitle' && subtitleDraft === draft) render()
          }
        },
        onBack: () => {
          currentRoute = 'home'
          render()
        },
        onClose: close,
        onStart: startSubtitle,
        onSetDisplayMode: setSubtitleDisplay,
        onStop: stopSubtitle,
      })
      return

    case 'capture':
      renderCaptureView(app, {
        onBack: () => {
          currentRoute = 'home'
          render()
        },
        onClose: close,
      })
      return

    case 'home':
    default:
      renderHomeView(app, {
        afterPress,
        state: runtimeState,
        onScreenshot: () => afterHomeSave(startScreenshot),
        // 登录和站点授权需直接沿用点击手势，不能排在设置回包之后。
        onLogin: () => { ++homeIntent; return loginFromHome() },
        actionError,
        canUseSite,
        onApply: applyHome,
        onOpenByok: () => afterHomeSave(() => { settingsInitialTab = 'byok'; currentRoute = 'settings'; render() }),
        videoProbe,
        onToggleSite: async enabled => { ++homeIntent; await toggleSite(enabled) },
        onOpenSettings: () => afterHomeSave(() => {
          settingsInitialTab = undefined
          currentRoute = 'settings'
          render()
        }),
        onOpenAccount: () => afterHomeSave(() => {
          settingsInitialTab = 'platform'
          currentRoute = 'settings'
          render()
        }),
        // 词本只依赖刚选中的引擎；实际账号归属仍由后台核对，无需等待设置写入。
        onOpenVocab: engine => { ++homeIntent; void openBook(vocabProvider(engine)) },
        onOpenSubtitle: () => afterHomeSave(async () => {
          subtitleDraft = undefined
          currentRoute = 'subtitle'
          actionError = ''
          await refreshData()
          render()
        }),
        onOpenCapture: () => {
          ++homeIntent
          currentRoute = 'capture'
          render()
        },
        onClose: close,
      })
  }
}

// 词本停留期间换号，先移除旧账号的内容和撤销条，不能让迟到的读取结果覆盖新身份。
chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[SESSION_PLATFORM_ACCOUNT]
  if (area !== 'session' || !change || currentRoute !== 'vocab') return
  const before = (change.oldValue ?? null) as PlatformAccount | null
  const after = (change.newValue ?? null) as PlatformAccount | null
  if (cloudAuthScope(before) === cloudAuthScope(after)) return
  const revision = ++vocabRevision
  vocabItems = null
  vocabScope = null
  afterPress.cancel()
  app.replaceChildren()
  void readSiteState().then(state => {
    if (revision !== vocabRevision || currentRoute !== 'vocab') return
    if (state) runtimeState = state
    return openBook(!state?.account && book === 'platform' ? 'native' : book)
  })
})

async function init(): Promise<void> {
  await loadActiveTab()
  await refreshData()
  render()
}

void init()
