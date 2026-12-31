import { isCaptureMessage, routeCapture } from './capture-router.js'
import { runByokSubtitleBatch, runByokTranslate } from './byok-client.js'
import { listCloudEngines, runCloudTranslation } from './cloud-client.js'
import { ensureValidPlatformToken, launchPlatformLogin, revokePlatformLogin } from './platform-auth.js'
import { runPlatformSubtitleBatch, runPlatformTranslate } from './platform-client.js'
import { armScreenshot, cancelScreenshot, captureAndRecognize, isScreenshotEditor, watchScreenshotTab } from './screenshot-ocr.js'
import {
  hasOriginPermission,
  syncOpenSiteTabs,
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

/** 浏览器重启可能只留下偏好。未登录时划词、字幕、词本和计费上下文都应使用本机。 */
function activeProvider(settings: TranslateSettings, account: PlatformAccount | null) {
  return settings.provider === 'platform' && !account ? 'native' : settings.provider
}

/** 绑定用户看到的服务与扣费主体，不能用旧卡片把请求改投另一个账号。 */
function billingContext(settings: TranslateSettings, account: PlatformAccount | null, provider = activeProvider(settings, account)): string {
  if (provider === 'native') return 'native:local'
  return provider === 'platform'
    ? 'platform:' + (account?.sub ?? '')
    : JSON.stringify(['byok', settings.byok.baseUrl, settings.byok.model, settings.byokRevision])
}

function isFromPopup(sender: chrome.runtime.MessageSender): boolean {
  return sender.url === chrome.runtime.getURL('popup.html')
}

async function isAuthorizedContentSender(sender: chrome.runtime.MessageSender, ocrId?: string): Promise<boolean> {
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
  if (ocrId) return isScreenshotEditor(ocrId, sender)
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
  const provider = activeProvider(settings, account)
  const billingLabel =
    provider === 'native' ? NATIVE_BILLING_LABEL :
      provider === 'byok'
      ? byokHost
        ? `${byokHost} · 服务商计费`
        : '自有 API · 服务商计费'
      : account?.displayName
        ? `${account.displayName} · 本人额度`
        : '使用本人额度'

  const cloud = settings.cloudEngine
  // 浏览器重启可能已清除会话。无有效身份时仍可点击本机翻译。
  const preferred = settings.provider === 'native' && cloud ? cloud : settings.provider
  const locked = !account && (preferred === 'platform' || usesProjectTranslationKey(preferred))
  const selectionEngine = locked ? 'native' : preferred
  return {
    selectionEngine, sourceLang: settings.sourceLang,
    contexts: {
      native: billingContext(settings, account, 'native'),
      byok: billingContext(settings, account, 'byok'),
      platform: billingContext(settings, account, 'platform'),
    },
    billingContext: billingContext(settings, account),
    origin,
    host,
    siteEnabled,
    hasPermission,
    provider,
    targetLang: settings.targetLang,
    theme: settings.theme,
    billingLabel,
    providerReady: provider !== 'byok' || byokReady,
    account,
    byok: {
      baseUrl: settings.byok.baseUrl,
      model: settings.byok.model,
      hasKey,
      host: byokHost,
      boundOrigin,
    },
    identityScope: resolveIdentityScope(provider, account),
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

// 只记录近期实际核对过星标的标签与文档，不在后台缓存词或原句。后台休眠后由页面重新聚焦时补查。
const vocabReaders = new Map<number, { documentId: string; scope: string }>()
chrome.tabs.onRemoved.addListener(tabId => vocabReaders.delete(tabId))

/** 只向同一词本的其他文档发送无正文的失效通知，不等待回查，避免与词本串行队列相互等待。 */
function notifyVocabChange(scope: string, sender: chrome.runtime.MessageSender): void {
  for (const [tabId, reader] of vocabReaders) {
    if (reader.scope !== scope || reader.documentId === sender.documentId) continue
    void chrome.tabs.sendMessage(tabId, { type: 'px:vocab-changed' }, { documentId: reader.documentId })
      .catch(() => null)
      .then(reply => {
        // 原卡片关闭、文档导航或标签已关闭时移除旧登记，不删除刚切换的新卡片。
        if (!reply?.ok && vocabReaders.get(tabId) === reader) vocabReaders.delete(tabId)
      })
  }
}

// 关闭弹窗不会打断授权；多个入口同时点击时只保留一个登录窗口。
let pendingLogin: ReturnType<typeof launchPlatformLogin> | undefined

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
      await syncOpenSiteTabs(state, msg.tabId)
      return { ok: true, state }
    }

    case 'px:save-settings': {
      if (!isFromPopup(sender)) return { ok: false }
      const prev = await getSettings()
      const nextBaseUrl = msg.settings.byok?.baseUrl ?? prev.byok.baseUrl
      const prevOrigin = extractOriginSafe(prev.byok.baseUrl)
      const nextOrigin = extractOriginSafe(nextBaseUrl)
      if (msg.settings.provider === 'platform' && !await getPlatformAccount()) return { ok: false }
      if (msg.settings.provider === 'native' && msg.settings.cloudEngine &&
          (!isCloudEngine(msg.settings.cloudEngine) ||
            (usesProjectTranslationKey(msg.settings.cloudEngine) && !await getPlatformAccount()))) return { ok: false }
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
      if (!isFromPopup(sender)) {
        if (!await isAuthorizedContentSender(sender, msg.ocrId)) return { ok: false }
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
        if (!active?.id || active.id !== sender.tab?.id || active.url !== sender.url) return { ok: false }
      }
      const account = await getPlatformAccount()
      if (account) return { ok: true, account }
      pendingLogin ??= launchPlatformLogin(resetLockedDefault).finally(() => { pendingLogin = undefined })
      return pendingLogin
    }

    case 'px:platform-logout': {
      if (!isFromPopup(sender)) return { ok: false }
      abortPlatformRequests()
      // 如果正在用平台 AI，退出即回到能直接用的本机模式，不自动发起翻译。
      const settings = await getSettings()
      if (settings.provider === 'platform' || usesProjectTranslationKey(settings.cloudEngine)) {
        await saveSettings({ provider: 'native' })
      }
      const revokeStatus = await revokePlatformLogin()
      return { ok: true, ...revokeStatus }
    }

    case 'px:abort-request': {
      // 请求在自己的 finally 中释放编号，避免旧任务结束前同号任务被重复登记。
      inflight.get(msg.requestId)?.controller.abort()
      return { ok: true }
    }

    case 'px:screenshot-start':
      return isFromPopup(sender) ? armScreenshot(msg.tabId, msg.origin, msg.preferChinese === true) : { ok: false }

    case 'px:screenshot-cancel':
      await cancelScreenshot(msg.id, sender)
      return { ok: true }

    case 'px:screenshot-capture':
      // 截图不依赖整站权限；captureAndRecognize 单独校验弹窗签发的任务、标签、文档和视口。
      if (isFromPopup(sender)) return { kind: 'capture-failed' }
      return captureAndRecognize(msg.id, msg.rect, msg.viewport, sender)

    case 'px:cloud-engines': {
      if (!await isAuthorizedContentSender(sender, msg.ocrId)) return { ok: false }
      const engines = await listCloudEngines()
      return engines === null ? { ok: false } : { ok: true, engines }
    }

    case 'px:cloud-translate':
    case 'px:translate': {
      const { requestId } = msg.payload
      const tabId = sender.tab?.id
      const failure = { ok: false, error: {
        requestId, code: 'upstream_error', message: CLOUD_TRANSLATE_UNAVAILABLE,
      } }
      if (isFromPopup(sender) || tabId === undefined || sender.frameId !== 0 || inflight.has(requestId)) return failure
      // 在首个 await 前登记，快速切换时后一个可信点击接管本标签；旧请求不能清掉新任务。
      const old = inflightTabTranslate.get(tabId)
      if (old) inflight.get(old)?.controller.abort()
      const controller = new AbortController()
      const usesPlatformAccount = msg.type === 'px:cloud-translate'
        ? usesProjectTranslationKey(msg.payload.engine) : msg.payload.provider === 'platform'
      inflight.set(requestId, { controller, usesPlatformAccount })
      inflightTabTranslate.set(tabId, requestId)
      try {
        const [authorized, settings, account] = await Promise.all([
          isAuthorizedContentSender(sender, msg.ocrId), getSettings(), getPlatformAccount(),
        ])
        if (controller.signal.aborted || !authorized || !msg.payload.text.trim()) return failure
        const loginRequired = { ok: false, error: {
          requestId, code: 'auth_required', message: PLATFORM_RELOGIN_LABEL,
        } }
        const scope = cloudAuthScope(account)
        if (msg.type === 'px:cloud-translate') {
          const { payload } = msg
          if (!isCloudEngine(payload.engine) || payload.billingContext !== billingContext(settings, account)) return failure
          if (!usesPlatformAccount) return await runCloudTranslation(payload, controller.signal)
          if (!scope || payload.cloudAuthScope !== scope) return loginRequired
          const token = await ensureValidPlatformToken()
          const current = await getPlatformSessionSecrets()
          if (!token || controller.signal.aborted || current.token !== token ||
              cloudAuthScope(current.account) !== scope) return loginRequired
          const result = await runCloudTranslation(payload, controller.signal, token)
          if (!result.ok && result.error.code === 'auth_required' &&
              (await getPlatformSessionSecrets()).token === token) await clearPlatformSession()
          return result
        }

        // 卡片可临时使用 AI，不写入全局设置；始终核对实际选中的账户或 API 配置版本。
        const { payload } = msg
        if (payload.provider === 'native' ||
            payload.billingContext !== billingContext(settings, account, payload.provider)) return failure
        if (payload.provider === 'byok') {
          const apiKey = await getByokApiKey(settings.byok.baseUrl)
          if (controller.signal.aborted) return failure
          return await runByokTranslate(settings.byok, apiKey, payload, controller.signal)
        }
        if (payload.provider !== 'platform' || !scope || scope !== payload.authScope) return loginRequired
        return await runPlatformTranslate(payload, controller.signal)
      } finally {
        inflight.delete(requestId)
        if (inflightTabTranslate.get(tabId) === requestId) inflightTabTranslate.delete(tabId)
      }
    }

    case 'px:subtitle-batch': {
      const { payload } = msg
      const { requestId, provider } = payload
      if (isFromPopup(sender)) return { ok: false }
      if (inflight.has(requestId)) {
        return {
          ok: false,
          error: { requestId, code: 'aborted', message: '已有字幕批次在处理中。' },
        }
      }

      // 权限、登录与配置读取期间也可能收到停止消息，必须在第一个 await 前登记。
      const controller = new AbortController()
      const { signal } = controller
      const stopped = { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
      inflight.set(requestId, { controller, usesPlatformAccount: provider === 'platform' })
      try {
        if (!await isAuthorizedContentSender(sender)) {
          return {
            ok: false,
            error: { requestId, code: 'auth_required', message: '当前网站未启用字幕翻译。' },
          }
        }
        if (signal.aborted) return stopped
        const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
        if (signal.aborted) return stopped
        if (provider === 'native' || settings.provider !== provider ||
            payload.billingContext !== billingContext(settings, account)) {
          return {
            ok: false,
            error: { requestId, code: 'auth_required', message: '翻译服务已切换，已停止当前字幕批次。' },
          }
        }
        if (provider === 'byok') {
          const apiKey = await getByokApiKey(settings.byok.baseUrl)
          if (signal.aborted) return stopped
          return await runByokSubtitleBatch(settings.byok, apiKey, payload, signal)
        }
        return await runPlatformSubtitleBatch(payload, signal)
      } finally {
        inflight.delete(requestId)
      }
    }

    case 'px:vocab-list': {
      if (!isFromPopup(sender)) return { ok: false, items: [] }
      const scope = resolveIdentityScope(msg.provider, await getPlatformAccount())
      const items = await listVocab(scope)
      return { ok: true, items, identityScope: scope }
    }

    case 'px:vocab-check': {
      if (!(await isAuthorizedContentSender(sender, msg.ocrId))) return { ok: false, item: null }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(msg.provider, account)
      if (msg.billingContext !== billingContext(settings, account, msg.provider)) return { ok: false }
      const match = await findVocabMatch(scope, msg.word, msg.sourceLang, msg.targetLang)
      if (scope && sender.tab?.id !== undefined && sender.documentId && !isFromPopup(sender)) {
        vocabReaders.set(sender.tab.id, { documentId: sender.documentId, scope })
      }
      return { ok: true, item: match }
    }

    case 'px:vocab-save': {
      if (!(await isAuthorizedContentSender(sender, msg.ocrId))) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(msg.provider, account)
      if (!scope || msg.billingContext !== billingContext(settings, account, msg.provider)) {
        return { ok: false, message: '请先登录平行线，或在设置中使用自己的 API。' }
      }
      const saved = await saveVocabItem({ ...msg.item, identityScope: scope })
      notifyVocabChange(scope, sender)
      return { ok: true, ...saved }
    }

    case 'px:vocab-remove': {
      if (!(await isAuthorizedContentSender(sender, msg.ocrId))) return { ok: false }
      const [settings, account] = await Promise.all([getSettings(), getPlatformAccount()])
      const scope = resolveIdentityScope(msg.provider, account)
      if (msg.billingContext !== billingContext(settings, account, msg.provider)) return { ok: false }
      const removed = await removeVocabItem(scope, msg.id)
      if (removed) notifyVocabChange(removed.identityScope, sender)
      return { ok: true, removed }
    }

    case 'px:vocab-restore': {
      if (!isFromPopup(sender)) return { ok: false }
      const scope = resolveIdentityScope(msg.provider, await getPlatformAccount())
      const restored = await restoreVocabItem(scope, msg.item)
      if (restored && scope) notifyVocabChange(scope, sender)
      return { ok: restored }
    }
  }
  return { ok: false }
}

let captureSequence = Promise.resolve()
let vocabSequence = Promise.resolve()
let settingsSequence = Promise.resolve()

/** 仅在无会话时清除旧登录专属偏好。与手动修改排在同一队列，避免覆盖刚选的免费服务。 */
function resetLockedDefault(): Promise<void> {
  const result = settingsSequence.then(async () => {
    const settings = await getSettings()
    if (settings.provider !== 'platform' &&
        !(settings.provider === 'native' && usesProjectTranslationKey(settings.cloudEngine))) return
    if (!await getPlatformAccount()) await saveSettings({ provider: 'native' })
  })
  // 调用方仍收到本次失败，下一次偏好写入不继承队列的拒绝状态。
  settingsSequence = result.then(() => undefined, () => undefined)
  return result
}
watchScreenshotTab()

chrome.storage.onChanged.addListener((changes, area) => {
  const account = changes[SESSION_PLATFORM_ACCOUNT]
  if (area !== 'session' || !account) return
  const before = (account.oldValue ?? null) as PlatformAccount | null
  const after = (account.newValue ?? null) as PlatformAccount | null
  if (cloudAuthScope(before) === cloudAuthScope(after)) return
  // 退出、续期失败、换号都同步给已打开的选区，续期本身不丢弃同一账号的译文。
  abortPlatformRequests()
  for (const [tabId, reader] of vocabReaders) {
    if (reader.scope.startsWith('platform:')) vocabReaders.delete(tabId)
  }
  void (async () => {
    if (!after) await resetLockedDefault()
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
    // 所有词本共用同一存储数组。按到达顺序执行完整读改写，排队后再核对发送方和当前账号。
    const vocab = record.type.startsWith('px:vocab-')
    // 偏好也在同一个存储对象内；连续修改需要按顺序读改写，不能阻塞翻译或词本操作。
    const settings = record.type === 'px:save-settings'
    const previous = vocab ? vocabSequence : settings ? settingsSequence : undefined
    const run = () => handleTranslateMessage(record as WorkerMessage, sender)
    const result = (previous ? previous.then(run) : run()).catch(() => ({ ok: false }))
    // 失败仍返回原有失败状态；关闭标签页或一次写入失败不能阻塞下一条操作。
    if (vocab) vocabSequence = result.then(() => undefined)
    if (settings) settingsSequence = result.then(() => undefined)
    void result.then(reply)
    return true
  }
})
