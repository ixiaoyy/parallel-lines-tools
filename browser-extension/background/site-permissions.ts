import { getEnabledSites } from '../shared/storage.js'

const DYNAMIC_SCRIPT_ID = 'px-ai-translate-content-v1'

export function originToMatchPattern(origin: string): string | null {
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return `${parsed.origin}/*`
  } catch {
    return null
  }
}

export async function hasOriginPermission(origin: string): Promise<boolean> {
  const pattern = originToMatchPattern(origin)
  if (!pattern) return false
  try {
    return await chrome.permissions.contains({ origins: [pattern] })
  } catch {
    return false
  }
}

/** 根据用户已开启且已获权限的站点列表，动态注册/注销内容脚本。 */
export async function syncDynamicContentScripts(): Promise<void> {
  const sites = await getEnabledSites()
  const matches: string[] = []
  for (const [origin, info] of Object.entries(sites)) {
    if (!info?.enabled) continue
    const pattern = originToMatchPattern(origin)
    if (!pattern) continue
    if (await hasOriginPermission(origin)) {
      matches.push(pattern)
    }
  }

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [DYNAMIC_SCRIPT_ID],
    })
    if (matches.length === 0) {
      if (existing.length > 0) {
        await chrome.scripting.unregisterContentScripts({ ids: [DYNAMIC_SCRIPT_ID] })
      }
      return
    }
    const spec: chrome.scripting.RegisteredContentScript = {
      id: DYNAMIC_SCRIPT_ID,
      js: ['content-main.js'],
      matches,
      runAt: 'document_idle',
      allFrames: false,
      persistAcrossSessions: true,
    }
    if (existing.length > 0) {
      await chrome.scripting.updateContentScripts([spec])
    } else {
      await chrome.scripting.registerContentScripts([spec])
    }
  } catch {
    // 某些受限页面或浏览器策略下注册失败时，仍支持弹窗主动注入当前标签页。
  }
}

export async function injectContentScriptIfNeeded(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-main.js'],
    })
    return true
  } catch {
    return false
  }
}
