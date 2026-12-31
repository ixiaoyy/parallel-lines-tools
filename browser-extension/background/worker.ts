import { isCaptureMessage, routeCapture } from './capture-router.js'
import { runByokSubtitleBatch, runByokTranslate } from './byok-client.js'
import { listCloudEngines, runCloudTranslation } from './cloud-client.js'
import { ensureValidPlatformToken, launchPlatformLogin, revokePlatformLogin } from './platform-auth.js'
import { runPlatformSubtitleBatch, runPlatformTranslate } from './platform-client.js'
import { armScreenshot, cancelScreenshot, captureAndRecognize, watchScreenshotTab } from './screenshot-ocr.js'
import {
  hasOriginPermission,
  injectContentScriptIfNeeded,
  syncDynamicContentScripts,
} from './site-permissions.js'
import { extractByokHost } from '../shared/messages.js'
import type { WorkerMessage } from '../shared/messages.js'
import {
  cloudAuthScope, CLOUD_TRANSLATE_UNAVAILABLE, isCloudEngine, NATIVE_BILLING_LABEL,
  PLATFORM_RELOGIN_LABEL, usesProjectTranslationKey,
} from '../shared/providers.js'
import {
  clearByokApiKey,
  clearPlatformSession,
  extractOriginSafe,
  findVocabMatch,
  getByokApiKey,
  getByokKeyBoundOrigin,
  getEnabledSites,
  getPlatformAccount,
  getPlatformSessionSecrets,
  getSettings,
  listVocab,
  removeVocabItem,
  resolveIdentityScope,
  restoreVocabItem,
  saveSettings,
  saveVocabItem,
  SESSION_PLATFORM_ACCOUNT,
  setByokApiKey,
  setSiteEnabledState,
} from '../shared/storage.js'
import type { PlatformAccount, SiteRuntimeState, TranslateSettings } from '../shared/types.js'

const inflight = new Map<string, { controller: AbortController; usesPlatformAccount: boolean }>()
const inflightTabTranslate = new Map<number, string>()

/** 退出只中止依赖登录的任务，匿名引擎和自有 API 不受影响。 */
function abortPlatformRequests(): void {
  for (const task of inflight.values()) if (task.usesPlatformAccount) task.controller.abort()
}

/** 绑定用户看到的服务与扣费主体，不能用旧卡片把请求改投另一个账号。 */
function billingContext(settings: TranslateSettings, account: PlatformAccount | null): string {
  if (settings.provider === 'native') return 'native:local'
  return settings.provider === 'platform'
    ? 'platform:' + (account?.sub ?? '')
    : JSON.stringify(['byok', settings.byok.baseUrl, settings.byok.model, settings.byokRevision])
}

function isFromPopup(sender: chrome.runtime.MessageSender): boolean {
  return sender.url === chrome.runtime.getURL('popup.html')
}

async function isAuthorizedContentSender(sender: chrome.runtime.MessageSender): Promise<boolean> {
  if (isFromPopup(sender)) return true
  if (sender.frameId !== 0 || !sender.tab?.url) return false
  let origin = ''
  try {
    const parsed = new URL(sender.tab.url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    origin = parsed.origin
  } catch {
    return false
  }
  const [sites, permitted] = await Promise.all([getEnabledSites(), hasOriginPermission(origin)])
  return Boolean(sites[origin]?.enabled && permitted)
}

async function buildSiteState(origin: string, host: string): Promise<SiteRuntimeState> {
  const [settings, sites, account, hasPermission, boundOrigin] = await Promise.all([
    getSettings(),
    getEnabledSites(),
    getPlatformAccount(),
    origin ? hasOriginPermission(origin) : Promise.resolve(false),
    getByokKeyBoundOrigin(),
  ])
  const apiKey = await getByokApiKey(settings.byok.baseUrl)
  const siteEnabled = Boolean(origin && sites[origin]?.enabled && hasPermission)
  const byokHost = extractByokHost(settings.byok.baseUrl)
  const hasKey = Boolean(apiKey)
  const byokReady = Boolean(byokHost && settings.byok.model.trim() && hasKey)
  const platformReady = Boolean(account)
  const billingLabel =
    settings.provider === 'native' ? NATIVE_BILLING_LABEL :
      settings.provider === 'byok'
      ? byokHost
        ? `${byokHost} · 服务商计费`
        : '自有 API · 服务商计费'
      : account?.displayName
        ? `${account.displayName} · 本人额度`
        : '使用本人额度'

  return {
    billingContext: billingContext(settings, account),
    origin,
    host,
    siteEnabled,
    hasPermission,
    provider: settings.provider,
    targetLang: settings.targetLang,
    theme: settings.theme,
    billingLabel,
    providerReady: settings.provider === 'native' || (settings.provider === 'byok' ? byokReady : platformReady),
    account,
    byok: {
      baseUrl: settings.byok.baseUrl,
      model: settings.byok.model,
      hasKey,
      host: byokHost,
      boundOrigin,
    },
    identityScope: resolveIdentityScope(settings.provider, account),
  }
}

async function broadcastStateToTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => [])
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue
    try {
      const parsed = new URL(tab.url)
      const state = await buildSiteState(parsed.origin, parsed.host)
      await chrome.tabs.sendMessage(tab.id, { type: 'px:state-updated', state }).catch(() => {})
    } catch {
      // 忽略未注入脚本的标签页
    }
  }
}

async function handleTranslateMessage(msg: WorkerMessage, sender: chrome.runtime.MessageSender) {
  switch (msg.type) {
    case 'px:get-site-state':
      if (!isFromPopup(sender) && sender.frameId !== 0) return { ok: false }
      return { ok: true, state: await buildSiteState(msg.origin, msg.host) }

    case 'px:toggle-site': {
      if (!isFromPopup(sender)) return { ok: false }
      await setSiteEnabledState(msg.origin, msg.host, msg.enabled)
      await syncDynamicContentScripts()
      const state = await buildSiteState(msg.origin, msg.host)
      if (msg.tabId) {
        if (msg.enabled && state.hasPermission) {
          await injectContentScriptIfNeeded(msg.tabId)
        }
      }
      // 页面已加载时注销动态脚本不会移除旧监听；同站其他标签也必须停止接收选区。
      await broadcastStateToTabs()
      return { ok: true, state }
    }

    case 'px:save-settings': {
      if (!isFromPopup(sender)) return { ok: false }
      const prev = await getSettings()
      const nextBaseUrl = msg.settings.byok?.baseUrl ?? prev.byok.baseUrl
      const prevOrigin = extractOriginSafe(prev.byok.baseUrl)
      const nextOrigin = extractOriginSafe(nextBaseUrl)
      if ((msg.settings.provider && msg.settings.provider !== prev.provider) ||
          msg.settings.byok || msg.clearApiKey || msg.apiKey) {
        for (const task of inflight.values()) task.controller.abort()
      }

      if (msg.clearApiKey) {
        await clearByokApiKey()
      } else if (typeof msg.apiKey === 'string' && msg.apiKey.trim()) {
        await setByokApiKey(nextBaseUrl, msg.apiKey)
      } else if (prevOrigin && nextOrigin !== prevOrigin) {
        // 更换服务地址时立即清除绑定到旧地址的密钥，绝不把旧密钥发给新地址
        await clearByokApiKey()
      }

      // 同一地址改用另一把密钥也会改变计费账户，旧选区及字幕授权不能沿用。
      const rotated = msg.clearApiKey || msg.apiKey || nextOrigin !== prevOrigin
      await saveSettings(rotated ? { ...msg.settings, byokRevision: crypto.randomUUID() } : msg.settings)
      await broadcastStateToTabs()
      return { ok: true }
    }

    case 'px:platform-login': {
      if (!isFromPopup(sender)) return { ok: false, message: '仅允许在扩展弹窗内登录。' }
      const result = await launchPlatformLogin()
      if (result.ok) {
        // 登录只解锁权限，不切换用户当前选择的翻译服务。
        await saveSettings({ onboardingDone: true })
      }
      return result
    }

    case 'px:platform-logout': {
      if (!isFromPopup(sender)) return { ok: false }
      abortPlatformRequests()
      // 如果正在用平台 AI，退出即回到能直接用的本机模式，不自动发起翻译。
      if ((await getSettings()).provider === 'platform') await saveSettings({ provider: 'native' })
      const revokeStatus = await revokePlatformLogin()
      return { ok: true, ...revokeStatus }
    }

    case 'px:abort-request': {
      const task = inflight.get(msg.requestId)
      if (task) {
        task.controller.abort()
        inflight.delete(msg.requestId)
      }
      return { ok: true }
    }

    case 'px:screenshot-start':
      return isFromPopup(sender) ? armScreenshot(msg.tabId) : { ok: false }

    case 'px:screenshot-cancel':
      cancelScreenshot(msg.id, sender)
      return { ok: true }

    case 'px:screenshot-capture':
      if (isFromPopup(sender) || !await isAuthorizedContentSender(sender)) return { kind: 'capture-failed' }
      return captureAndRecognize(msg.id, msg.rect, msg.viewport, sender)

    case 'px:cloud-engines': {
      if (isFromPopup(sender) || !(await isAuthorizedContentSender(sender))) return { ok: false }
      return { ok: true, engines: await listCloudEngines() }
    }

    case 'px:cloud-translate': {
      const { payload } = msg
      const failure = { ok: false, error: {
        requestId: payload.requestId, code: 'upstream_error', message: CLOUD_TRANSLATE_UNAVAILABLE,
      } }
      const tabId = sender.tab?.id
      if (isFromPopup(sender) || tabId === undefined || !isCloudEngine(payload.engine) ||
          inflight.has(payload.requestId) || inflightTabTranslate.has(tabId)) return failure
      const controller = new AbortController()
      const usesPlatformAccount = usesProjectTranslationKey(payload.engine)
      inflight.set(payload.requestId, { controller, usesPlatformAccount })
      inflightTabTranslate.set(tabId, payload.requestId)
      try {
        const [authorized, settings] = await Promise.all([isAuthorizedContentSender(sender), getSettings()])
        // 只有主动确认的本机选区能对比；对需要登录的服务绑定该次确认所见账号。
        if (controller.signal.aborted || !authorized || settings.provider !== 'native' ||
            payload.billingContext !== billingContext(settings, null)) return failure
        if (!usesPlatformAccount) return await runCloudTranslation(payload, controller.signal)
        const loginRequired = { ok: false, error: {
          requestId: payload.requestId, code: 'auth_required', message: PLATFORM_RELOGIN_LABEL,
        } }
        if (!payload.cloudAuthScope ||
            payload.cloudAuthScope !== cloudAuthScope(await getPlatformAccount())) return loginRequired
        const token = await ensureValidPlatformToken()
        const current = await getPlatformSessionSecrets()
        if (!token || controller.signal.aborted || current.token !== token ||
            cloudAuthScope(current.account) !== payload.cloudAuthScope) return loginRequired
        const result = await runCloudTranslation(payload, controller.signal, token)
        if (!result.ok && result.error.code === 'auth_required' &&
            (await getPlatformSessionSecrets()).token === token) await clearPlatformSession()
        return result
      } finally {
        if (inflight.get(payload.requestId)?.controller === controller) inflight.delete(payload.requestId)
        if (inflightTabTranslate.get(tabId) === payload.requestId) inflightTabTranslate.delete(tabId)
      }
    }

    case 'px:translate': {
      if (!(await isAuthorizedContentSender(sender))) {
        return {
          ok: false,
          error: {
            requestId: msg.payload.requestId,
            code: 'auth_required',
            message: '当前网站未启用划词翻译。',
          },
        }
      }
      const { payload } = msg
      if (isFromPopup(sender)) return { ok: false }
      const trimmed = payload.text.trim()
      if (!trimmed) {
        return {
          ok: false,
          error: { requestId: payload.requestId, code: 'too_long', message: '未检测到可翻译的选中文字。' },
        }
      }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const tabKey = sender.tab?.id ?? -1
      if (inflight.has(payload.requestId) || (tabKey !== -1 && inflightTabTranslate.has(tabKey))) {
        return {
          ok: false,
          error: { requestId: payload.requestId, code: 'aborted', message: '已有翻译请求在进行中。' },
        }
      }
      // 本机翻译只在网页隔离环境中执行，绝不从后台转发给任一收费服务。
      if (payload.provider === 'native' || settings.provider !== payload.provider ||
          payload.billingContext !== billingContext(settings, account)) {
        return {
          ok: false,
          error: {
            requestId: payload.requestId,
            code: 'auth_required',
            message: '翻译服务已切换，请重新确认后再翻译。',
          },
        }
      }
      const controller = new AbortController()
      inflight.set(payload.requestId, { controller, usesPlatformAccount: settings.provider === 'platform' })
      if (tabKey !== -1) inflightTabTranslate.set(tabKey, payload.requestId)
      try {
        if (payload.provider === 'byok') {
          const apiKey = await getByokApiKey(settings.byok.baseUrl)
          return await runByokTranslate(settings.byok, apiKey, payload, controller.signal)
        }
        return await runPlatformTranslate(payload, controller.signal)
      } finally {
        inflight.delete(payload.requestId)
        if (inflightTabTranslate.get(tabKey) === payload.requestId) inflightTabTranslate.delete(tabKey)
      }
    }

    case 'px:subtitle-batch': {
      if (!(await isAuthorizedContentSender(sender))) {
        return {
          ok: false,
          error: {
            requestId: msg.payload.requestId,
            code: 'auth_required',
            message: '当前网站未启用字幕翻译。',
          },
        }
      }
      const { payload } = msg
      if (isFromPopup(sender)) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      if (inflight.has(payload.requestId)) {
        return {
          ok: false,
          error: { requestId: payload.requestId, code: 'aborted', message: '已有字幕批次在处理中。' },
        }
      }
      if (payload.provider === 'native' || settings.provider !== payload.provider ||
          payload.billingContext !== billingContext(settings, account)) {
        return {
          ok: false,
          error: {
            requestId: payload.requestId,
            code: 'auth_required',
            message: '翻译服务已切换，已停止当前字幕批次。',
          },
        }
      }
      const controller = new AbortController()
      inflight.set(payload.requestId, { controller, usesPlatformAccount: settings.provider === 'platform' })
      try {
        if (payload.provider === 'byok') {
          const apiKey = await getByokApiKey(settings.byok.baseUrl)
          return await runByokSubtitleBatch(settings.byok, apiKey, payload, controller.signal)
        }
        return await runPlatformSubtitleBatch(payload, controller.signal)
      } finally {
        inflight.delete(payload.requestId)
      }
    }

    case 'px:vocab-list': {
      if (!isFromPopup(sender)) return { ok: false, items: [] }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(settings.provider, account)
      const items = await listVocab(scope)
      return { ok: true, items, identityScope: scope }
    }

    case 'px:vocab-check': {
      if (!(await isAuthorizedContentSender(sender))) return { ok: false, item: null }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(settings.provider, account)
      if (msg.billingContext !== billingContext(settings, account)) return { ok: false }
      const match = await findVocabMatch(scope, msg.word, msg.sourceLang, msg.targetLang)
      return { ok: true, item: match }
    }

    case 'px:vocab-save': {
      if (!(await isAuthorizedContentSender(sender))) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(settings.provider, account)
      if (!scope || msg.billingContext !== billingContext(settings, account)) {
        return { ok: false, message: '请先登录平行线，或在设置中使用自己的 API。' }
      }
      const saved = await saveVocabItem({ ...msg.item, identityScope: scope })
      return { ok: true, ...saved }
    }

    case 'px:vocab-remove': {
      if (!(await isAuthorizedContentSender(sender))) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(settings.provider, account)
      if (msg.billingContext !== billingContext(settings, account)) return { ok: false }
      const removed = await removeVocabItem(scope, msg.id)
      return { ok: true, removed }
    }

    case 'px:vocab-restore': {
      if (!isFromPopup(sender)) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(settings.provider, account)
      const restored = await restoreVocabItem(scope, msg.item)
      return { ok: restored }
    }
  }
  return { ok: false }
}

let captureSequence = Promise.resolve()
watchScreenshotTab()

chrome.storage.onChanged.addListener((changes, area) => {
  const account = changes[SESSION_PLATFORM_ACCOUNT]
  if (area !== 'session' || !account) return
  const before = (account.oldValue ?? null) as PlatformAccount | null
  const after = (account.newValue ?? null) as PlatformAccount | null
  if (cloudAuthScope(before) === cloudAuthScope(after)) return
  // 退出、续期失败、换号都同步给已打开的选区，续期本身不丢弃同一账号的译文。
  abortPlatformRequests()
  void (async () => {
    if (!after && (await getSettings()).provider === 'platform' && !await getPlatformAccount()) {
      await saveSettings({ provider: 'native' })
    }
    await broadcastStateToTabs()
  })()
})

chrome.runtime.onInstalled.addListener(() => {
  void syncDynamicContentScripts()
})
chrome.runtime.onStartup.addListener(() => {
  void syncDynamicContentScripts()
})

chrome.runtime.onMessage.addListener((data, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !data || typeof data !== 'object') return
  const record = data as Record<string, unknown>
  if (isCaptureMessage(record)) {
    captureSequence = captureSequence
      .then(() => routeCapture(record, sender))
      .then(reply, () => reply({ status: record.type === 'deliver' ? 'unknown' : 'expired' }))
    return true
  }
  if (typeof record.type === 'string' && record.type.startsWith('px:')) {
    void handleTranslateMessage(record as WorkerMessage, sender).then(reply, () =>
      reply({ ok: false }),
    )
    return true
  }
})
