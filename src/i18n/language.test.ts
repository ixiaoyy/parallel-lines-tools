import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInstance } from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import i18n from './index';

afterEach(() => {
  localStorage.removeItem('lang');
  vi.restoreAllMocks();
});

/** 使用生产检测配置验证优先级，不依赖测试机的实际浏览器语言。 */
async function detectLanguage(browser: string[], saved?: string) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(browser[0]);
  if (saved) localStorage.setItem('lang', saved);
  const instance = createInstance().use(LanguageDetector);
  await instance.init({
    supportedLngs: i18n.options.supportedLngs,
    fallbackLng: i18n.options.fallbackLng,
    load: i18n.options.load,
    detection: i18n.options.detection,
    resources: Object.fromEntries(
      ['zh', 'en', 'ja'].map((language) => [language, { translation: {} }])
    )
  });
  return instance.language;
}

describe('language selection', () => {
  it('sets the document language after synchronous first-load detection', () => {
    const language = i18n.resolvedLanguage || i18n.language || 'zh';
    expect(document.documentElement.lang).toBe(
      language === 'zh' ? 'zh-CN' : language
    );
  });

  it('uses browser English on a first visit', async () => {
    expect(await detectLanguage(['en-US', 'en'])).toBe('en-US');
  });

  it('keeps a saved manual selection ahead of browser language', async () => {
    expect(await detectLanguage(['en-US'], 'zh')).toBe('zh');
    expect(localStorage.getItem('lang')).toBe('zh');
  });

  it('keeps the existing non-English languages available', async () => {
    expect(await detectLanguage(['en-US'], 'ja')).toBe('ja');
  });

  it('falls back to Chinese for unsupported languages', async () => {
    expect(await detectLanguage(['ko-KR'])).toBe('zh');
  });

  it('updates the document language when the user switches', async () => {
    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    await i18n.changeLanguage('zh');
    expect(document.documentElement.lang).toBe('zh-CN');
  });
});
