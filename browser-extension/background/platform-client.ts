import type {
  SubtitleBatchRequest,
  SubtitleBatchResult,
  TranslateErrorPayload,
  TranslateRequestPayload,
  TranslateSuccessPayload,
} from '../shared/types.js'
import { selectionTranslation } from '../shared/languages.js'
import { clearPlatformSession, getPlatformAccount, getPlatformOrigin, getPlatformSessionSecrets } from '../shared/storage.js'
import { ensureValidPlatformToken } from './platform-auth.js'
import { parseDictionaryContent, parseSubtitleBatchContent } from './byok-client.js'

const PLATFORM_TIMEOUT_MS = 90_000

interface PlatformTranslateBody {
  mode: 'translate' | 'word' | 'subtitle'
  text?: string
  cues?: Array<{ index: number; text: string }>
  source_lang: string
  target_lang: string
}

/**
 * 复用主站真实 SSE 协议（见 ParallelLines/apps/api/app/api/ai_stream.py）：
 * - event: model  -> data: {"id": "..."}
 * - event: delta  -> data: {"text": "..."}
 * - event: done   -> data: {}
 * - event: error  -> data: {"code": "...", "message": "..."}
 */
async function callPlatformTranslateEndpoint(
  body: PlatformTranslateBody,
  externalSignal: AbortSignal,
  requestId: string,
  billingContext: string,
): Promise<{ ok: true; content: string } | { ok: false; error: TranslateErrorPayload }> {
  const token = await ensureValidPlatformToken()
  if (!token) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'auth_required',
        message: '请先登录平行线，或在设置中使用自己的 API。',
      },
    }
  }

  const origin = await getPlatformOrigin()
  // 等待续期时可能已经停止或换号，发送正文前再次核对。
  const current = await getPlatformSessionSecrets()
  if (externalSignal.aborted || current.token !== token || 'platform:' + current.account?.sub !== billingContext) {
    return { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
  }
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  const timeoutId = self.setTimeout(() => controller.abort(), PLATFORM_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(`${origin}/api/v1/workspace/ai/translate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
  } catch {
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
    if (externalSignal.aborted) {
      return { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
    }
    return {
      ok: false,
      error: {
        requestId,
        code: 'settlement_unknown',
        message: '回答中断，未自动重试。',
      },
    }
  }

  if (response.status === 401) {
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
    if ((await getPlatformSessionSecrets()).token === token) await clearPlatformSession()
    return {
      ok: false,
      error: { requestId, code: 'auth_required', message: '登录已失效，请重新登录。' },
    }
  }
  if (response.status === 402) {
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
    return {
      ok: false,
      error: { requestId, code: 'quota_insufficient', message: '请联系管理员开通 AI 额度。' },
    }
  }
  if (response.status === 413) {
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
    return {
      ok: false,
      error: { requestId, code: 'too_long', message: '请求超过大小上限。' },
    }
  }
  if (response.status === 429) {
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
    return {
      ok: false,
      error: { requestId, code: 'rate_limited', message: '模型请求过多，请稍后重试。' },
    }
  }
  if (!response.ok || !response.body) {
    let message = '工作台 AI 暂不可用。'
    try {
      const errJson = (await response.json()) as { error?: { message?: string } }
      if (typeof errJson?.error?.message === 'string' && errJson.error.message.trim()) {
        message = errJson.error.message.trim()
      }
    } catch {
      // 保留默认提示
    } finally {
      clearTimeout(timeoutId)
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
    return {
      ok: false,
      error: { requestId, code: 'upstream_error', message },
    }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = ''
  let output = ''
  let completed = false

  const consumeFrame = (frame: string): TranslateErrorPayload | null => {
    let eventName = 'message'
    const dataLines: string[] = []
    for (const rawLine of frame.split(/\r?\n/)) {
      if (rawLine.startsWith('event:')) {
        eventName = rawLine.slice(6).trim()
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).trim())
      }
    }
    if (eventName === 'message' && !dataLines.length) return null
    if (completed || !dataLines.length) throw new Error('invalid_translation_frame')
    const rawData = dataLines.join('\n')
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>
    } catch {
      throw new Error('invalid_translation_frame')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_translation_frame')
    if (eventName === 'done') {
      completed = true
      return null
    }
    if (eventName === 'delta' && typeof parsed.text === 'string') {
      output += parsed.text
      return null
    }
    if (eventName === 'error') {
      const code = typeof parsed.code === 'string' ? parsed.code : ''
      const message =
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : '回答中断，未自动重试。'
      if (code === 'workspace_ai_session_invalid') {
        return { requestId, code: 'auth_required', message }
      }
      if (code === 'workspace_ai_insufficient_quota') {
        return { requestId, code: 'quota_insufficient', message }
      }
      return { requestId, code: 'upstream_error', message }
    }
    if (eventName !== 'model') throw new Error('invalid_translation_frame')
    return null
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > 256 * 1024 || output.length > 64 * 1024) throw new Error('invalid_translation_frame')
      let sepIndex = buffer.search(/\r?\n\r?\n/)
      while (sepIndex !== -1) {
        const frame = buffer.slice(0, sepIndex)
        const matchLen = buffer.slice(sepIndex).startsWith('\r\n\r\n') ? 4 : 2
        buffer = buffer.slice(sepIndex + matchLen)
        const err = consumeFrame(frame)
        if (err) {
          if (err.code === 'auth_required' && (await getPlatformSessionSecrets()).token === token) {
            await clearPlatformSession()
          }
          return { ok: false, error: err }
        }
        sepIndex = buffer.search(/\r?\n\r?\n/)
      }
    }
    if ((buffer + decoder.decode()).trim()) throw new Error('incomplete_translation_frame')
  } catch {
    if (externalSignal.aborted) {
      return { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
    }
    return {
      ok: false,
      error: { requestId, code: 'settlement_unknown', message: '回答中断，未自动重试。' },
    }
  } finally {
    // 响应不完整或出现错误帧时也要结束读取，禁止后台继续等待。
    controller.abort()
    reader.releaseLock()
    clearTimeout(timeoutId)
    externalSignal.removeEventListener('abort', onExternalAbort)
  }

  if (externalSignal.aborted || (await getPlatformSessionSecrets()).token !== token) {
    return { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
  }
  if (!output.trim() || !completed) {
    return {
      ok: false,
      error: { requestId, code: 'settlement_unknown', message: '回答中断，未自动重试。' },
    }
  }
  const content = body.mode === 'translate' && body.text ? selectionTranslation(body.text, output) : output.trim()
  return { ok: true, content }
}

export async function runPlatformTranslate(
  req: TranslateRequestPayload,
  signal: AbortSignal,
): Promise<{ ok: true; data: TranslateSuccessPayload } | { ok: false; error: TranslateErrorPayload }> {
  const result = await callPlatformTranslateEndpoint(
    {
      mode: req.kind === 'word' ? 'word' : 'translate',
      text: req.text,
      source_lang: req.sourceLang,
      target_lang: req.targetLang,
    },
    signal,
    req.requestId,
    req.billingContext,
  )
  if (!result.ok) return result
  const account = await getPlatformAccount()
  const billingLabel = account?.displayName ? `${account.displayName} · 本人额度` : '使用本人额度'
  if (req.kind === 'word') {
    const parsed = parseDictionaryContent(result.content, req.text.trim())
    return {
      ok: true,
      data: {
        requestId: req.requestId,
        kind: parsed.dictionary ? 'word' : 'translate',
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        provider: 'platform',
        billingLabel,
        translation: parsed.translation,
        dictionary: parsed.dictionary,
      },
    }
  }
  return {
    ok: true,
    data: {
      requestId: req.requestId,
      kind: 'translate',
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      provider: 'platform',
      billingLabel,
      translation: result.content,
    },
  }
}

export async function runPlatformSubtitleBatch(
  req: SubtitleBatchRequest,
  signal: AbortSignal,
): Promise<{ ok: true; data: SubtitleBatchResult } | { ok: false; error: TranslateErrorPayload }> {
  const result = await callPlatformTranslateEndpoint(
    {
      mode: 'subtitle',
      cues: req.cues,
      source_lang: req.sourceLang,
      target_lang: req.targetLang,
    },
    signal,
    req.requestId,
    req.billingContext,
  )
  if (!result.ok) return result
  const parsed = parseSubtitleBatchContent(result.content, req.cues)
  if (parsed.items.length === 0) {
    return {
      ok: false,
      error: {
        requestId: req.requestId,
        code: 'settlement_unknown',
        message: '回答中断，未自动重试。',
      },
    }
  }
  return {
    ok: true,
    data: {
      requestId: req.requestId,
      sessionId: req.sessionId,
      items: parsed.items,
      missingIndices: parsed.missingIndices,
    },
  }
}
