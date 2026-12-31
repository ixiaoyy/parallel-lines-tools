import type {
  ByokSettings,
  DictionaryResult,
  SubtitleBatchRequest,
  SubtitleBatchResult,
  TranslateErrorPayload,
  TranslateRequestPayload,
  TranslateSuccessPayload,
} from '../shared/types.js'
import { languageLabel, selectionTranslation, TARGET_LANGUAGES } from '../shared/languages.js'
import { extractByokHost, normalizeByokOriginPattern } from '../shared/messages.js'

/** 规范化 OpenAI 兼容 Chat Completions 地址，不重复拼接 /v1 或 /chat/completions。 */
export function resolveCompletionsEndpoint(baseUrl: string): string {
  const cleaned = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(cleaned)) return cleaned
  if (/\/v\d+$/i.test(cleaned)) return `${cleaned}/chat/completions`
  return `${cleaned}/v1/chat/completions`
}

export function buildTranslateMessages(req: TranslateRequestPayload): Array<{ role: string; content: string }> {
  const target = languageLabel(req.targetLang)
  // 仅将用户选定的内置语言名写进指令；自动检测仍由模型根据本次文本判断。
  const source = req.explicitSource && TARGET_LANGUAGES.find(item => item.code === req.sourceLang)?.label
  const direction = source ? `原文语言为${source}。` : ''
  if (req.kind === 'word') {
    return [
      {
        role: 'system',
        content: [
          `你是一位精准的双语词典与语言助手。${direction}请针对用户提供的单个词或短语给出 ${target} 释义。`,
          '严格输出单个 JSON 对象，不要包含 Markdown 代码块或多余说明，结构如下：',
          '{"word":"原词","phonetic":"可靠国际音标，无可靠音标则为空字符串","senses":[{"pos":"词性缩写如 n. / v. / adj.","meaning":"简洁常用释义"}],"example":{"phrase":"自然简短的常见搭配或短句","translation":"对应的目标语言解释"},"fallbackTranslation":"直接译文"}',
          '只输出可靠内容；例句是 AI 生成的用法示例，不得假设上下文。',
        ].join('\n'),
      },
      { role: 'user', content: req.text },
    ]
  }
  return [
    {
      role: 'system',
      content: [
        `你是专业翻译助手。${direction}请将用户提供的文本准确、自然地翻译为 ${target}。`,
        '保留原有分段结构；仅输出译文正文，不要添加解释、引号、网址或前缀。',
      ].join('\n'),
    },
    { role: 'user', content: req.text },
  ]
}

export function buildSubtitleMessages(
  req: SubtitleBatchRequest,
): Array<{ role: string; content: string }> {
  const target = languageLabel(req.targetLang)
  const payload = req.cues.map((c) => ({ index: c.index, text: c.text }))
  return [
    {
      role: 'system',
      content: [
        `你是专业视频字幕翻译助手。请将下列字幕条目翻译为自然、简洁、适合屏幕阅读的 ${target}。`,
        '严格按原 index 返回 JSON 对象：{"items":[{"index":0,"translation":"译文"}]}。',
        '不要合并或跳过条目，不要输出 Markdown 代码块或多余说明。',
      ].join('\n'),
    },
    { role: 'user', content: JSON.stringify(payload) },
  ]
}

export function parseDictionaryContent(
  raw: string,
  originalWord: string,
): { translation: string; dictionary?: DictionaryResult } {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>
    // 词卡、复制和收藏共用同一组有效义项。保留模型顺序，跳过空义项但不截短结果。
    const sensesRaw = Array.isArray(parsed.senses) ? parsed.senses : []
    const senses = sensesRaw
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const pos = typeof (entry as Record<string, unknown>).pos === 'string'
          ? String((entry as Record<string, unknown>).pos).trim()
          : ''
        const meaning = typeof (entry as Record<string, unknown>).meaning === 'string'
          ? String((entry as Record<string, unknown>).meaning).trim()
          : ''
        return meaning ? { pos, meaning } : null
      })
      .filter((x): x is { pos: string; meaning: string } => Boolean(x))

    const phonetic = typeof parsed.phonetic === 'string' ? parsed.phonetic.trim() : ''
    const exampleObj = parsed.example && typeof parsed.example === 'object'
      ? (parsed.example as Record<string, unknown>)
      : null
    const phrase = typeof exampleObj?.phrase === 'string' ? exampleObj.phrase.trim() : ''
    const exTrans = typeof exampleObj?.translation === 'string' ? exampleObj.translation.trim() : ''
    const fallback = typeof parsed.fallbackTranslation === 'string'
      ? parsed.fallbackTranslation.trim()
      : ''

    if (senses.length > 0) {
      const summary = senses.map((s) => (s.pos ? `${s.pos} ${s.meaning}` : s.meaning)).join('；')
      return {
        translation: fallback || summary,
        dictionary: {
          // 收藏键只取真实选区，避免模型改变词形。
          word: originalWord,
          phonetic: phonetic || undefined,
          senses,
          example: phrase && exTrans ? { phrase, translation: exTrans } : undefined,
        },
      }
    }
    if (fallback) return { translation: fallback }
  } catch {
    // 模型未返回 JSON 时优雅降级为普通译文，绝不发起第二次调用。
  }
  return { translation: raw.trim() }
}

export function parseSubtitleBatchContent(
  raw: string,
  requested: Array<{ index: number; text: string }>,
): { items: Array<{ index: number; translation: string }>; missingIndices: number[] } {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const requestedIndices = requested.map((c) => c.index)
  const validIndices = new Set(requestedIndices)
  // 重复编号不猜哪条正确；保留无歧义的结果，缺失项只允许手动补译。
  const translations = new Map<number, string | null>()
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown> | unknown[]
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Record<string, unknown>).items)
        ? ((parsed as Record<string, unknown>).items as unknown[])
        : []
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') return { items: [], missingIndices: requestedIndices }
      const idx = (entry as Record<string, unknown>).index
      const tr = (entry as Record<string, unknown>).translation
      if (typeof idx !== 'number' || !validIndices.has(idx)) {
        return { items: [], missingIndices: requestedIndices }
      }
      translations.set(idx, translations.has(idx) || typeof tr !== 'string' ? null : tr.trim())
    }
  } catch {
    // 解析失败时全部记为缺失，由调用方保留原字幕并提供手动重试路径
  }
  const items = requestedIndices.flatMap(index => {
    const translation = translations.get(index)
    return translation ? [{ index, translation }] : []
  })
  const missingIndices = requestedIndices.filter(idx => !translations.get(idx))
  return { items, missingIndices }
}

async function callByokChat(
  config: ByokSettings,
  apiKey: string,
  messages: Array<{ role: string; content: string }>,
  signal: AbortSignal,
  requestId: string,
): Promise<{ ok: true; content: string; host: string } | { ok: false; error: TranslateErrorPayload }> {
  const host = extractByokHost(config.baseUrl)
  const originPattern = normalizeByokOriginPattern(config.baseUrl)
  if (!host || !originPattern || !config.model.trim() || !apiKey.trim()) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'byok_incomplete',
        message: '请先在设置中填写 API 基础地址、模型 ID 和 API Key。',
      },
    }
  }
  const hasOriginPerm = await chrome.permissions.contains({ origins: [originPattern] })
  if (!hasOriginPerm) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'byok_permission_missing',
        message: '尚未获得该 API 域名的访问权限，请前往设置重新保存。',
      },
    }
  }

  const endpoint = resolveCompletionsEndpoint(config.baseUrl)
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  const timeoutId = self.setTimeout(() => controller.abort(), 45_000)

  try {
    if (signal.aborted) controller.abort()
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        messages,
        temperature: 0.2,
        stream: false,
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    return await readByokResponse(response, requestId, host)
  } catch {
    if (signal.aborted) {
      return { ok: false, error: { requestId, code: 'aborted', message: '已停止等待。' } }
    }
    return {
      ok: false,
      error: {
        requestId,
        code: 'network_error',
        message: '连接自有 API 失败，请检查地址和网络后核对服务商账单再决定是否重试。',
      },
    }
  } finally {
    clearTimeout(timeoutId)
    signal.removeEventListener('abort', onAbort)
  }
}

/** 读取正文也受同一停止信号与总超时约束，拒绝模型明确标记的非正常结束。 */
async function readByokResponse(response: Response, requestId: string, host: string): ReturnType<typeof callByokChat> {
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'auth_required',
        message: '自有 API 鉴权失败，请检查 API Key 或模型权限。',
      },
    }
  }
  if (response.status === 429) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'rate_limited',
        message: '模型请求过多，请稍后重试。',
      },
    }
  }
  if (!response.ok) {
    return {
      ok: false,
      error: {
        requestId,
        code: 'upstream_error',
        message: `自有 API 返回异常（HTTP ${response.status}），请检查端点与模型配置。`,
      },
    }
  }

  try {
    const json = (await response.json()) as {
      choices?: Array<{ finish_reason?: string | null; message?: { content?: string } }>
    }
    const choice = json.choices?.[0]
    if (choice?.finish_reason === 'length') {
      return {
        ok: false,
        error: {
          requestId,
          code: 'too_long',
          message: '模型输出达到长度上限，译文可能不完整，请缩小选区后重试。',
        },
      }
    }
    const content = choice?.message?.content
    if ((choice?.finish_reason != null && choice.finish_reason !== 'stop') || typeof content !== 'string' || !content.trim()) {
      return {
        ok: false,
        error: {
          requestId,
          code: 'settlement_unknown',
          message: '未收到完整译文，请先核对服务商账单再决定是否重试。',
        },
      }
    }
    return { ok: true, content, host }
  } catch {
    return {
      ok: false,
      error: {
        requestId,
        code: 'settlement_unknown',
        message: '响应格式异常，请先核对服务商账单再决定是否重试。',
      },
    }
  }
}

export async function runByokTranslate(
  config: ByokSettings,
  apiKey: string,
  req: TranslateRequestPayload,
  signal: AbortSignal,
): Promise<{ ok: true; data: TranslateSuccessPayload } | { ok: false; error: TranslateErrorPayload }> {
  const result = await callByokChat(
    config,
    apiKey,
    buildTranslateMessages(req),
    signal,
    req.requestId,
  )
  if (!result.ok) return result
  const billingLabel = `${result.host} · 服务商计费`
  if (req.kind === 'word') {
    const parsed = parseDictionaryContent(result.content, req.text.trim())
    return {
      ok: true,
      data: {
        requestId: req.requestId,
        kind: parsed.dictionary ? 'word' : 'translate',
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        provider: 'byok',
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
      provider: 'byok',
      billingLabel,
      translation: selectionTranslation(req.text, result.content),
    },
  }
}

export async function runByokSubtitleBatch(
  config: ByokSettings,
  apiKey: string,
  req: SubtitleBatchRequest,
  signal: AbortSignal,
): Promise<{ ok: true; data: SubtitleBatchResult } | { ok: false; error: TranslateErrorPayload }> {
  const result = await callByokChat(
    config,
    apiKey,
    buildSubtitleMessages(req),
    signal,
    req.requestId,
  )
  if (!result.ok) return result
  const parsed = parseSubtitleBatchContent(result.content, req.cues)
  if (parsed.items.length === 0) {
    return {
      ok: false,
      error: {
        requestId: req.requestId,
        code: 'settlement_unknown',
        message: '未收到完整译文，请先核对服务商账单再决定是否重试。',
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
