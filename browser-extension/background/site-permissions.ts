import { getEnabledSites } from '../shared/storage.js'
import type { SiteRuntimeState } from '../shared/types.js'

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

/** 指定文档时只注入检查过的页面；截图入口仍使用自身核对过的活动标签。 */
export async function injectContentScriptIfNeeded(tabId: number, documentId?: string): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: documentId ? { tabId, documentIds: [documentId] } : { tabId },
      files: ['content-main.js'],
    })
    return true
  } catch {
    return false
  }
}

/** 动态注册只覆盖后续加载。已打开的同源页面优先更新现有监听，开启时才给缺少监听的文档补注入。 */
export async function syncOpenSiteTabs(state: SiteRuntimeState, activeId?: number): Promise<void> {
  const pattern = originToMatchPattern(state.origin)
  if (!pattern) return
  const tabs = await chrome.tabs.query({ url: pattern, discarded: false })
  const ids = tabs.flatMap(tab => tab.id !== undefined && tab.url && new URL(tab.url).origin === state.origin
    ? [tab.id] : [])
  // 先处理用户正在看的页面；不唤醒已丢弃的标签，不把开关广播到其他网站。
  if (activeId !== undefined && ids.includes(activeId)) {
    ids.splice(ids.indexOf(activeId), 1)
    ids.unshift(activeId)
  }
  for (const tabId of ids) {
    const reply = await chrome.tabs.sendMessage(tabId, { type: 'px:state-updated', state }).catch(() => null)
    if (reply?.ok || !state.siteEnabled) continue
    // 查询之后标签可能已经跳转。只核对顶层来源，固定文档 ID，导航时不向新页面重试。
    const [page] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (origin: string) => location.origin === origin,
      args: [state.origin],
    }).catch(() => [])
    if (page?.result && page.documentId) await injectContentScriptIfNeeded(tabId, page.documentId)
  }
}
