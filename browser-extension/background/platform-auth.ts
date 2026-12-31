import {
  clearPlatformSession,
  getPlatformOrigin,
  getPlatformSessionSecrets,
  savePlatformSession,
} from '../shared/storage.js'
import type { PlatformAccount } from '../shared/types.js'

const EXT_CLIENT_ID = 'parallellines-translate-ext'
const RENEW_SKEW_MS = 5 * 60 * 1000
const AUTH_FETCH_TIMEOUT_MS = 12_000

let authGeneration = 0
let pendingRenew: Promise<string | null> | null = null
let pendingRenewController: AbortController | null = null

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

async function computeS256Challenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier)
  const digest = await crypto.subtle.digest('SHA-256', encoded)
  return base64UrlEncode(new Uint8Array(digest))
}

/** 授权接口响应只在后台读取；用统一的超时覆盖响应头和正文。 */
async function fetchJsonWithTimeout<T = ExchangeApiData>(
  url: string,
  init: RequestInit,
  timeoutMs = AUTH_FETCH_TIMEOUT_MS,
  externalController?: AbortController,
): Promise<{ status: number; ok: boolean; body?: { data?: T } }> {
  const controller = externalController ?? new AbortController()
  const timer = self.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      ...init,
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    // 授权响应必须在同一时间预算内完整读完，避免仅收到响应头便取消超时。
    const body = response.ok ? await response.json() : undefined
    return { status: response.status, ok: response.ok, body }
  } finally {
    clearTimeout(timer)
  }
}

interface ExchangeApiData {
  access_token: string
  expires_at: number
  grant_id: string
  sub: string
  display_name: string
  default_model?: string
}

export type PlatformLoginResult =
  | { ok: true; account: PlatformAccount }
  | { ok: false; cancelled?: boolean; message: string }

function bumpGenerationAndCancelRenew(): number {
  authGeneration += 1
  if (pendingRenewController) {
    pendingRenewController.abort()
    pendingRenewController = null
  }
  pendingRenew = null
  return authGeneration
}

/**
 * 使用 chrome.identity.launchWebAuthFlow + PKCE S256 完成平行线主站扩展授权。
 * 新授权通过校验后先同步未登录时的默认服务，不把上次账号的收费项带入新会话。
 */
export async function launchPlatformLogin(prepareDefaults: () => Promise<void>): Promise<PlatformLoginResult> {
  const myGen = bumpGenerationAndCancelRenew()
  const origin = await getPlatformOrigin()
  const redirectUri = chrome.identity.getRedirectURL('translate-auth')
  const verifier = randomBase64Url(48)
  const challenge = await computeS256Challenge(verifier)
  const state = randomBase64Url(24)

  const authUrl = new URL('/auth/extension-translate', origin)
  authUrl.searchParams.set('client_id', EXT_CLIENT_ID)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('code_challenge', challenge)
  authUrl.searchParams.set('code_challenge_method', 'S256')
  authUrl.searchParams.set('state', state)

  let callbackUrl: string | undefined
  try {
    callbackUrl = await chrome.identity.launchWebAuthFlow({
      url: authUrl.toString(),
      interactive: true,
    })
  } catch (error) {
    // 原生登录窗口无法打开与用户主动取消分开处理。
    if (error instanceof Error && /cancel|closed|did not approve|denied|取消|关闭|拒绝/i.test(error.message)) {
      return { ok: false, cancelled: true, message: '已取消授权。' }
    }
    return { ok: false, message: '连接平行线登录服务失败，请稍后重试。' }
  }

  if (!callbackUrl) {
    return { ok: false, cancelled: true, message: '已取消授权。' }
  }

  let parsedCallback: URL
  try {
    parsedCallback = new URL(callbackUrl)
  } catch {
    return { ok: false, message: '登录校验失败，请重新登录。' }
  }

  const returnedState = parsedCallback.searchParams.get('state')
  const code = parsedCallback.searchParams.get('code')
  const errParam = parsedCallback.searchParams.get('error')
  // 确认和取消都必须对应同一条已登记的回调与登录请求。
  if (parsedCallback.origin + parsedCallback.pathname !== redirectUri ||
      parsedCallback.username || parsedCallback.password || parsedCallback.hash ||
      returnedState !== state || parsedCallback.searchParams.getAll('state').length !== 1) {
    return { ok: false, message: '登录校验失败，请重新登录。' }
  }
  if (myGen !== authGeneration || (errParam === 'access_denied' && !code)) {
    return { ok: false, cancelled: true, message: '已取消授权。' }
  }
  if (!code || errParam || parsedCallback.searchParams.getAll('code').length !== 1) {
    return { ok: false, message: '登录校验失败，请重新登录。' }
  }

  let response: Awaited<ReturnType<typeof fetchJsonWithTimeout<ExchangeApiData>>>
  try {
    response = await fetchJsonWithTimeout(`${origin}/api/v1/auth/extension-translate/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: EXT_CLIENT_ID,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
      }),
    })
  } catch {
    return { ok: false, message: '连接平行线登录服务失败，请稍后重试。' }
  }

  if (!response.ok) {
    return { ok: false, message: '登录已失效，请重新登录。' }
  }

  try {
    const payload = response.body?.data
    if (
      !payload ||
      typeof payload.access_token !== 'string' ||
      typeof payload.grant_id !== 'string' ||
      typeof payload.sub !== 'string' ||
      typeof payload.expires_at !== 'number'
    ) {
      return { ok: false, message: '登录响应异常，请重新登录。' }
    }
    if (myGen !== authGeneration) {
      return { ok: false, cancelled: true, message: '已取消授权。' }
    }
    const account: PlatformAccount = {
      sub: payload.sub,
      authScope: crypto.randomUUID(),
      displayName: payload.display_name || '平行线用户',
      defaultModel: payload.default_model || '平台默认模型',
      expiresAt: payload.expires_at * 1000,
    }
    await prepareDefaults()
    // 等待偏好保存期间用户仍可退出；旧授权不得重新写回。
    if (myGen !== authGeneration) return { ok: false, cancelled: true, message: '已取消授权。' }
    await savePlatformSession(account, payload.access_token, payload.grant_id)
    return { ok: true, account }
  } catch {
    return { ok: false, message: '登录响应异常，请重新登录。' }
  }
}

/**
 * 30 分钟短期令牌安全续期：若主站会话有效且授权未撤销，无感续发新令牌；
 * 若续期途中发生退出、换号或授权变更，通过代际号与会话核对丢弃旧结果，绝不回写旧账号。
 */
export async function ensureValidPlatformToken(): Promise<string | null> {
  const { account, token, grantId } = await getPlatformSessionSecrets()
  if (!account || !token || !grantId) return null
  if (account.expiresAt - Date.now() > RENEW_SKEW_MS) {
    return token
  }
  if (pendingRenew) return pendingRenew

  const capturedGen = authGeneration
  const origSub = account.sub
  const origGrantId = grantId
  const controller = new AbortController()
  pendingRenewController = controller

  pendingRenew = (async () => {
    try {
      const origin = await getPlatformOrigin()
      const response = await fetchJsonWithTimeout(
        `${origin}/api/v1/auth/extension-translate/renew`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ grant_id: origGrantId }),
        },
        AUTH_FETCH_TIMEOUT_MS,
        controller,
      )
      // 续期返回后再次校验代际号与当前会话归属，防止退出/换号竞态复活旧账号
      if (capturedGen !== authGeneration) return null
      const latest = await getPlatformSessionSecrets()
      if (capturedGen !== authGeneration || !latest.account || latest.account.sub !== origSub || latest.grantId !== origGrantId) {
        return null
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) await clearPlatformSession()
        return null
      }
      const payload = response.body?.data
      if (capturedGen !== authGeneration) return null
      if (
        !payload ||
        typeof payload.access_token !== 'string' ||
        typeof payload.expires_at !== 'number' ||
        typeof payload.sub !== 'string' ||
        payload.sub !== origSub || payload.grant_id !== origGrantId
      ) {
        await clearPlatformSession()
        return null
      }
      const nextAccount: PlatformAccount = {
        ...account,
        sub: payload.sub,
        displayName: payload.display_name || account.displayName,
        defaultModel: payload.default_model || account.defaultModel,
        expiresAt: payload.expires_at * 1000,
      }
      await savePlatformSession(nextAccount, payload.access_token, payload.grant_id || origGrantId)
      return payload.access_token
    } catch {
      if (capturedGen !== authGeneration) return null
      return account.expiresAt > Date.now() ? token : null
    } finally {
      if (pendingRenewController === controller) {
        pendingRenewController = null
        pendingRenew = null
      }
    }
  })()
  return pendingRenew
}

export async function revokePlatformLogin(): Promise<{
  localCleared: true
  serverRevoked: boolean
}> {
  bumpGenerationAndCancelRenew()
  const { token, grantId } = await getPlatformSessionSecrets()
  // 先清本地会话，保证界面与生词本瞬间隔离；再向服务端撤销并如实回报结果
  await clearPlatformSession()
  if (!token || !grantId) {
    return { localCleared: true, serverRevoked: true }
  }
  const origin = await getPlatformOrigin()
  try {
    const res = await fetchJsonWithTimeout<{ revoked: boolean }>(
      `${origin}/api/v1/auth/extension-translate/revoke`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ grant_id: grantId }),
      },
      5000,
    )
    return { localCleared: true, serverRevoked: res.ok && res.body?.data?.revoked === true }
  } catch {
    return { localCleared: true, serverRevoked: false }
  }
}
