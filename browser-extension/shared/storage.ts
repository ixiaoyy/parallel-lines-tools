import type {
  EnabledSitesMap,
  PlatformAccount,
  ProviderMode,
  TranslateSettings,
  VocabItem,
} from './types.js'
import { isCloudEngine } from './providers.js'
import { TARGET_LANGUAGES, normalizeWordKey } from './languages.js'
import { normalizeVocabSentence, vocabWordRange } from './vocab-context.js'

const SETTINGS_KEY = 'px_translate_settings_v1'
const SITES_KEY = 'px_translate_sites_v1'
const VOCAB_KEY = 'px_translate_vocab_v1'

// 敏感凭据仅存 chrome.storage.session，关闭浏览器后自动销毁，不写入 local/sync/页面。
const SESSION_BYOK_KEY = 'px_byok_api_key_bound_v1'
export const SESSION_PLATFORM_ACCOUNT = 'px_platform_account_session_v1'
const SESSION_PLATFORM_TOKEN = 'px_platform_token_session_v1'
const SESSION_PLATFORM_GRANT = 'px_platform_grant_session_v1'
const SESSION_PLATFORM_DEV_ORIGIN = 'px_platform_dev_origin_v1'

interface BoundByokKey {
  origin: string
  key: string
}

export const DEFAULT_SETTINGS: TranslateSettings = {
  provider: 'native',
  targetLang: 'zh-CN',
  theme: 'auto',
  byok: {
    baseUrl: '',
    model: '',
  },
  sourceLang: 'auto',
}

export function extractOriginSafe(urlStr: string): string {
  try {
    const parsed = new URL(urlStr.trim())
    if (parsed.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
      return ''
    }
    return parsed.origin
  } catch {
    return ''
  }
}

export async function getSettings(): Promise<TranslateSettings> {
  const data = await chrome.storage.local.get(SETTINGS_KEY)
  const raw = data[SETTINGS_KEY] as Partial<TranslateSettings> | undefined
  return {
    // 仅首次使用默认本机翻译；升级不覆盖已选的 AI 服务。
    provider: raw?.provider === 'platform' || raw?.provider === 'byok' ? raw.provider : DEFAULT_SETTINGS.provider,
    targetLang: typeof raw?.targetLang === 'string' && raw.targetLang ? raw.targetLang : 'zh-CN',
    theme: raw?.theme === 'light' || raw?.theme === 'dark' ? raw.theme : 'auto',
    byok: {
      baseUrl: typeof raw?.byok?.baseUrl === 'string' ? raw.byok.baseUrl : '',
      model: typeof raw?.byok?.model === 'string' ? raw.byok.model : '',
    },
    cloudEngine: isCloudEngine(raw?.cloudEngine) ? raw.cloudEngine : undefined,
    sourceLang: TARGET_LANGUAGES.find(lang => lang.code === raw?.sourceLang)?.code ?? 'auto',
    byokRevision: raw?.byokRevision,
  }
}

export async function saveSettings(patch: Partial<TranslateSettings>): Promise<TranslateSettings> {
  const current = await getSettings()
  const next: TranslateSettings = {
    ...current,
    ...patch,
    // 设置页明确切回本机或 AI 时，也要清掉先前选作默认的常规云引擎。
    cloudEngine: patch.provider ? patch.cloudEngine : current.cloudEngine,
    byok: patch.byok ? { ...current.byok, ...patch.byok } : current.byok,
  }
  if (next.sourceLang === next.targetLang) next.sourceLang = 'auto'
  await chrome.storage.local.set({ [SETTINGS_KEY]: next })
  return next
}

export async function getEnabledSites(): Promise<EnabledSitesMap> {
  const data = await chrome.storage.local.get(SITES_KEY)
  const raw = data[SITES_KEY]
  if (!raw || typeof raw !== 'object') return {}
  return raw as EnabledSitesMap
}

export async function setSiteEnabledState(
  origin: string,
  host: string,
  enabled: boolean,
): Promise<EnabledSitesMap> {
  const map = await getEnabledSites()
  map[origin] = { enabled, host, updatedAt: Date.now() }
  await chrome.storage.local.set({ [SITES_KEY]: map })
  return map
}

/** 密钥严格绑定目标服务 origin，更换服务地址绝不把旧密钥发给新地址。 */
export async function getByokApiKey(baseUrl: string): Promise<string> {
  const expectedOrigin = extractOriginSafe(baseUrl)
  if (!expectedOrigin) return ''
  const data = await chrome.storage.session.get(SESSION_BYOK_KEY)
  const bound = data[SESSION_BYOK_KEY] as Partial<BoundByokKey> | undefined
  if (!bound || typeof bound.key !== 'string' || bound.origin !== expectedOrigin) {
    return ''
  }
  return bound.key
}

export async function getByokKeyBoundOrigin(): Promise<string> {
  const data = await chrome.storage.session.get(SESSION_BYOK_KEY)
  const bound = data[SESSION_BYOK_KEY] as Partial<BoundByokKey> | undefined
  return bound && typeof bound.origin === 'string' && typeof bound.key === 'string' && bound.key
    ? bound.origin
    : ''
}

export async function setByokApiKey(baseUrl: string, apiKey: string): Promise<void> {
  const trimmed = apiKey.trim()
  const origin = extractOriginSafe(baseUrl)
  if (!trimmed || !origin) {
    await chrome.storage.session.remove(SESSION_BYOK_KEY)
    return
  }
  const bound: BoundByokKey = { origin, key: trimmed }
  await chrome.storage.session.set({ [SESSION_BYOK_KEY]: bound })
}

export async function clearByokApiKey(): Promise<void> {
  await chrome.storage.session.remove(SESSION_BYOK_KEY)
}

export async function getPlatformOrigin(): Promise<string> {
  const data = await chrome.storage.session.get(SESSION_PLATFORM_DEV_ORIGIN)
  const custom = data[SESSION_PLATFORM_DEV_ORIGIN]
  if (typeof custom === 'string' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(custom)) {
    return custom
  }
  return 'https://pingxingxian.space'
}

export async function savePlatformSession(
  account: PlatformAccount,
  token: string,
  grantId: string,
): Promise<void> {
  await chrome.storage.session.set({
    [SESSION_PLATFORM_ACCOUNT]: account,
    [SESSION_PLATFORM_TOKEN]: token,
    [SESSION_PLATFORM_GRANT]: grantId,
  })
}

export async function getPlatformAccount(): Promise<PlatformAccount | null> {
  const data = await chrome.storage.session.get(SESSION_PLATFORM_ACCOUNT)
  const account = data[SESSION_PLATFORM_ACCOUNT] as PlatformAccount | undefined
  if (!account || typeof account.sub !== 'string') return null
  return account
}

export async function getPlatformSessionSecrets(): Promise<{
  account: PlatformAccount | null
  token: string
  grantId: string
}> {
  const data = await chrome.storage.session.get([
    SESSION_PLATFORM_ACCOUNT,
    SESSION_PLATFORM_TOKEN,
    SESSION_PLATFORM_GRANT,
  ])
  const account = (data[SESSION_PLATFORM_ACCOUNT] as PlatformAccount | undefined) ?? null
  const token = typeof data[SESSION_PLATFORM_TOKEN] === 'string' ? data[SESSION_PLATFORM_TOKEN] : ''
  const grantId =
    typeof data[SESSION_PLATFORM_GRANT] === 'string' ? data[SESSION_PLATFORM_GRANT] : ''
  return { account, token, grantId }
}

export async function clearPlatformSession(): Promise<void> {
  await chrome.storage.session.remove([
    SESSION_PLATFORM_ACCOUNT,
    SESSION_PLATFORM_TOKEN,
    SESSION_PLATFORM_GRANT,
  ])
}

/**
 * 严格身份作用域隔离：
 * - 平台模式已登录：platform:<sub>
 * - 平台模式未登录：null（绝不默认读写 byok:local）
 * - 自有 API 模式：byok:local
 * - 本机翻译：native:local，只读写免登录生词
 */
export function resolveIdentityScope(
  provider: ProviderMode,
  account: PlatformAccount | null,
): string | null {
  if (provider === 'native') return 'native:local'
  if (provider === 'byok') return 'byok:local'
  if (account?.sub) return `platform:${account.sub}`
  return null
}

export async function listVocab(identityScope: string | null): Promise<VocabItem[]> {
  if (!identityScope) return []
  const data = await chrome.storage.local.get(VOCAB_KEY)
  const all = Array.isArray(data[VOCAB_KEY]) ? (data[VOCAB_KEY] as VocabItem[]) : []
  return all
    .filter((item) => item.identityScope === identityScope)
    .sort((a, b) => b.savedAt - a.savedAt)
}

/** 保留旧词条的归一化键；同键且含制表符时，再按实际行列比较，避免空列位置被折叠。 */
function matchesVocabText(saved: VocabItem, word: string, normalized: string): boolean {
  if (saved.normalizedWord !== normalized) return false
  if (!saved.word.includes('\t') && !word.includes('\t')) return true
  const layout = (value: string) => value.split(/\r?\n/).map(row =>
    row.split('\t').map(normalizeWordKey).join('\t')).join('\n')
  return layout(saved.word) === layout(word)
}

export async function saveVocabItem(
  item: Omit<VocabItem, 'id' | 'normalizedWord' | 'savedAt'> & { savedAt?: number },
): Promise<{ item: VocabItem; created: boolean }> {
  const data = await chrome.storage.local.get(VOCAB_KEY)
  const all = Array.isArray(data[VOCAB_KEY]) ? (data[VOCAB_KEY] as VocabItem[]) : []
  const normalizedWord = normalizeWordKey(item.word)
  const { sourceSentence, wordOffset, ...fields } = item
  const sentence = normalizeVocabSentence(sourceSentence)
  const range = vocabWordRange(sentence, item.word, wordOffset)
  const existing = all.find(
    (v) =>
      v.identityScope === item.identityScope &&
      v.sourceLang === item.sourceLang &&
      v.targetLang === item.targetLang &&
      matchesVocabText(v, item.word, normalizedWord),
  )
  if (existing) {
    // 显式补存旧词条时仅填空白原句，保留 ID、收藏时间及已经保存的原句。
    if (!existing.sourceSentence && sentence) {
      existing.sourceSentence = sentence
      if (range) existing.wordOffset = range.start
      await chrome.storage.local.set({ [VOCAB_KEY]: all })
    }
    return { item: existing, created: false }
  }
  const createdItem: VocabItem = {
    ...fields,
    ...(sentence ? { sourceSentence: sentence } : {}),
    ...(range ? { wordOffset: range.start } : {}),
    id: crypto.randomUUID(),
    normalizedWord,
    savedAt: item.savedAt ?? Date.now(),
  }
  all.unshift(createdItem)
  await chrome.storage.local.set({ [VOCAB_KEY]: all })
  return { item: createdItem, created: true }
}

export async function removeVocabItem(
  identityScope: string | null,
  id: string,
): Promise<VocabItem | null> {
  if (!identityScope) return null
  const data = await chrome.storage.local.get(VOCAB_KEY)
  const all = Array.isArray(data[VOCAB_KEY]) ? (data[VOCAB_KEY] as VocabItem[]) : []
  const index = all.findIndex((v) => v.identityScope === identityScope && v.id === id)
  if (index === -1) return null
  const [removed] = all.splice(index, 1)
  await chrome.storage.local.set({ [VOCAB_KEY]: all })
  return removed
}

/** 撤销删除必须核对数据归属，防止换号或退出后把旧账号生词写入当前身份。 */
export async function restoreVocabItem(
  identityScope: string | null,
  item: VocabItem,
): Promise<boolean> {
  if (!identityScope || item.identityScope !== identityScope) return false
  const data = await chrome.storage.local.get(VOCAB_KEY)
  const all = Array.isArray(data[VOCAB_KEY]) ? (data[VOCAB_KEY] as VocabItem[]) : []
  if (all.some((v) => v.id === item.id)) return true
  // 另一标签页已重新收藏时，不能通过撤销再写入重复词条。
  if (all.some(v => v.identityScope === identityScope && v.sourceLang === item.sourceLang &&
      v.targetLang === item.targetLang && matchesVocabText(v, item.word, item.normalizedWord))) return false
  all.unshift(item)
  await chrome.storage.local.set({ [VOCAB_KEY]: all })
  return true
}

export async function findVocabMatch(
  identityScope: string | null,
  word: string,
  sourceLang: string,
  targetLang: string,
): Promise<VocabItem | null> {
  if (!identityScope) return null
  const normalized = normalizeWordKey(word)
  const items = await listVocab(identityScope)
  return (
    items.find(
      (v) =>
        v.sourceLang === sourceLang &&
        v.targetLang === targetLang &&
        matchesVocabText(v, word, normalized),
    ) ?? null
  )
}
