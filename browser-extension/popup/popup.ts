import type {
  ContentProbeResponse,
  ContentSessionResponse,
} from '../shared/messages.js'
import { getSettings } from '../shared/storage.js'
import { SCREENSHOT_FAILED } from '../shared/screenshot.js'
import type {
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
import { renderOnboardingView } from './view-onboarding.js'
import { renderSettingsView } from './view-settings.js'
import { renderSubtitleView } from './view-subtitle.js'
import { renderVocabView } from './view-vocab.js'

type Route = 'home' | 'onboarding' | 'settings' | 'vocab' | 'subtitle' | 'capture'

const app = document.getElementById('app')!
let activeTabId: number | undefined
let activeOrigin = ''
let activeHost = ''
let canUseSite = false
let runtimeState: SiteRuntimeState | null = null
let vocabItems: VocabItem[] = []
let videoProbe: VideoSubtitleProbe | null = null
let currentRoute: Route = 'home'
let settingsInitialTab: ProviderMode | undefined
let screenshotError = ''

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

async function refreshData(): Promise<void> {
  const [stateRes, vocabRes] = await Promise.all([
    chrome.runtime.sendMessage({
      type: 'px:get-site-state',
      origin: activeOrigin,
      host: activeHost,
    }) as Promise<{ ok?: boolean; state?: SiteRuntimeState }>,
    chrome.runtime.sendMessage({ type: 'px:vocab-list' }) as Promise<{
      ok?: boolean
      items?: VocabItem[]
    }>,
  ])

  if (stateRes?.ok && stateRes.state) runtimeState = stateRes.state
  if (vocabRes?.ok && Array.isArray(vocabRes.items)) vocabItems = vocabRes.items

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
  if (activeTabId === undefined) return
  screenshotError = ''
  try {
    if (runtimeState?.siteEnabled || await toggleSite(true)) {
      const result = await chrome.runtime.sendMessage({ type: 'px:screenshot-start', tabId: activeTabId })
      if (result?.ok) {
        window.close()
        return
      }
    }
  } catch {
    // 当前页或权限已变化：不尝试截取其它标签页。
  }
  screenshotError = SCREENSHOT_FAILED
  render()
}

async function saveSettings(
  patch: Partial<TranslateSettings>,
  apiKey?: string,
  clearApiKey?: boolean,
): Promise<void> {
  await chrome.runtime.sendMessage({
    type: 'px:save-settings',
    settings: patch,
    apiKey,
    clearApiKey,
  })
  await refreshData()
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

function render(): void {
  if (!runtimeState) return
  const close = () => window.close()

  switch (currentRoute) {
    case 'onboarding':
      renderOnboardingView(app, {
        state: runtimeState,
        onScreenshot: canUseSite && chrome.offscreen ? startScreenshot : undefined,
        screenshotError,
        onApprovePlatform: async () => {
          if (!await toggleSite(true)) return
          if (runtimeState?.provider === 'native') {
            await saveSettings({ onboardingDone: true })
            currentRoute = 'home'
            render()
            return
          }
          const res = await loginPlatform()
          if (res.ok) {
            currentRoute = 'home'
            render()
            return
          }
          settingsInitialTab = 'platform'
          currentRoute = 'settings'
          render()
        },
        onOpenSettings: () => {
          settingsInitialTab = undefined
          currentRoute = 'settings'
          render()
        },
        onCancel: () => {
          currentRoute = 'home'
          render()
        },
      })
      return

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
        onToggleSite: async enabled => { await toggleSite(enabled) },
        onSaveSettings: saveSettings,
        onPlatformLogin: async () => {
          settingsInitialTab = 'platform'
          return loginPlatform()
        },
        onPlatformLogout: logoutPlatform,
      })
      return

    case 'vocab':
      renderVocabView(app, {
        items: vocabItems,
        identityScope: runtimeState.identityScope,
        onBack: () => {
          currentRoute = 'home'
          render()
        },
        onClose: close,
        onRemove: async (id) => {
          const res = (await chrome.runtime.sendMessage({ type: 'px:vocab-remove', id, billingContext: runtimeState?.billingContext })) as {
            ok?: boolean
            removed?: VocabItem | null
          }
          await refreshData()
          return res?.removed ?? null
        },
        onRestore: async (item) => {
          const res = (await chrome.runtime.sendMessage({ type: 'px:vocab-restore', item })) as {
            ok?: boolean
          }
          await refreshData()
          return Boolean(res?.ok)
        },
      })
      return

    case 'subtitle':
      if (!videoProbe) {
        currentRoute = 'home'
        render()
        return
      }
      renderSubtitleView(app, {
        state: runtimeState,
        probe: videoProbe,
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
        state: runtimeState,
        onScreenshot: canUseSite && chrome.offscreen ? startScreenshot : undefined,
        screenshotError,
        canUseSite,
        vocabCount: vocabItems.length,
        videoProbe,
        onToggleSite: async enabled => { await toggleSite(enabled) },
        onOpenSettings: () => {
          settingsInitialTab = undefined
          currentRoute = 'settings'
          render()
        },
        onOpenAccount: () => {
          settingsInitialTab = 'platform'
          currentRoute = 'settings'
          render()
        },
        onOpenVocab: () => {
          currentRoute = 'vocab'
          render()
        },
        onOpenSubtitle: () => {
          currentRoute = 'subtitle'
          render()
        },
        onOpenCapture: () => {
          currentRoute = 'capture'
          render()
        },
        onClose: close,
      })
  }
}

async function init(): Promise<void> {
  await loadActiveTab()
  await refreshData()
  const settings = await getSettings()
  if (canUseSite && !settings.onboardingDone && !runtimeState?.siteEnabled) {
    currentRoute = 'onboarding'
  } else {
    currentRoute = 'home'
  }
  render()
}

void init()
