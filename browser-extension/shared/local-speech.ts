import { SPEAK } from './reading-icons.js'

/** 只比较浏览器声明为本机的音色。先匹配完整标签，再匹配同地区、同文字系统和同语种。 */
function localVoice(code: string): SpeechSynthesisVoice | undefined {
  if (!code || code === 'auto' || !window.speechSynthesis) return
  const language = code.toLowerCase().replaceAll('_', '-')
  const base = language.split('-')[0]
  const candidates = window.speechSynthesis.getVoices().filter(voice =>
    voice.localService && voice.lang.toLowerCase().split(/[-_]/)[0] === base)
  const exact = candidates.find(voice => voice.lang.toLowerCase().replaceAll('_', '-') === language)
  if (exact) return exact
  if (language.includes('-')) {
    const wanted = locale(language)
    if (wanted) {
      const locales = candidates.map(voice => locale(voice.lang))
      const regional = locales.findIndex(item => item?.region === wanted.region && item?.script === wanted.script)
      if (regional >= 0) return candidates[regional]
      const sameScript = locales.findIndex(item => item?.script === wanted.script)
      if (sameScript >= 0) return candidates[sameScript]
    }
  }
  return candidates.find(voice => voice.default) ?? candidates[0]
}

/** 系统音色可能使用下划线或非标准标签；无法解析时只参与基本语言匹配。 */
function locale(code: string): Intl.Locale | undefined {
  try {
    return new Intl.Locale(code.replaceAll('_', '-')).maximize()
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

// 一个文档只监听一次。音色可能分批到达，弱引用避免旧词卡和原文随页面常驻。
const speakers = new Map<WeakRef<HTMLButtonElement>, string>()

function update(button: HTMLButtonElement, code: string): void {
  button.disabled = !localVoice(code)
  button.title = button.disabled ? '使用系统本机语音朗读' : '朗读原文'
}

/** 重绘时清理旧按钮，音色列表更新时重新核对仍可见的按钮。 */
function refreshSpeakers(): void {
  for (const [ref, code] of speakers) {
    const button = ref.deref()
    if (!button?.isConnected) speakers.delete(ref)
    else update(button, code)
  }
}

/** 只响应本人点击，使用时重新核对音色，不借用网络音色或中断页面自己的朗读。 */
export function pronounce(text: string, code: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'px-icon-btn px-speaker'
  button.setAttribute('aria-label', '朗读原文')
  button.innerHTML = SPEAK
  const speech = window.speechSynthesis
  if (speech) {
    refreshSpeakers()
    speakers.set(new WeakRef(button), code)
    speech.addEventListener('voiceschanged', refreshSpeakers)
  }
  update(button, code)
  button.addEventListener('click', event => {
    if (!event.isTrusted || !button.isConnected || speech?.speaking || speech?.pending) return
    const voice = localVoice(code)
    if (!voice) return update(button, code)
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    speech.speak(line)
  })
  return button
}
