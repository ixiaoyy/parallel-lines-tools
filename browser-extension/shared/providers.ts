import { CLOUD_ENGINES } from './types.js'
import type { CloudEngine, ComparisonEngine, PlatformAccount, ProviderMode } from './types.js'

export const PROVIDER_LABELS: Readonly<Record<ProviderMode | CloudEngine, string>> = {
  native: '本机翻译',
  libretranslate: 'LibreTranslate',
  indextranslate: 'B 站 Index-Translate',
  google: 'Google Translate',
  microsoft: 'Microsoft Translator',
  rapidapi: 'RapidAPI Text Translator',
  baidu: '百度翻译',
  aliyun: '阿里云机器翻译',
  youdao: '有道翻译',
  platform: '平行线 AI',
  byok: '自有 API',
}

export const NATIVE_BILLING_LABEL = '仅本机 · 不扣额度'
export const INDEX_BILLING_LABEL = 'B 站公开免费接口'
export const CLOUD_TRANSLATE_UNAVAILABLE = '该翻译服务暂不可用，请稍后重试或切换引擎。'
export const PLATFORM_RELOGIN_LABEL = '登录已失效，请重新登录。'

export function isCloudEngine(value: unknown): value is CloudEngine {
  return CLOUD_ENGINES.some((engine) => engine === value)
}

/** 本机和 B 站免登录；LibreTranslate 等项目 Key 引擎共用一次扩展授权。 */
export function usesProjectTranslationKey(engine: unknown): boolean {
  return isCloudEngine(engine) && engine !== 'indextranslate'
}

/** 仅用非凭据标识隔离卡片与缓存；旧版本保存的账号仍可沿用。 */
export function cloudAuthScope(account: PlatformAccount | null): string | null {
  return account?.authScope ?? account?.sub ?? null
}

/** 项目引擎的收藏随登录账号隔离；免费选区仍写入原有本机生词本。 */
export function vocabProvider(engine: ComparisonEngine): ProviderMode {
  if (engine === 'byok') return 'byok'
  return engine === 'platform' || usesProjectTranslationKey(engine) ? 'platform' : 'native'
}
