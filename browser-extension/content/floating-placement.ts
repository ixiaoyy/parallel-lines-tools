import type { SelectionSnapshot } from './selection.js'
import type { SubtitleWordArea } from './subtitle-words.js'

/** 以选区为锚点在视口内放置浮窗，字幕词卡额外避开字幕条。 */
export function positionFloatingBox(
  box: HTMLElement, snapshot: SelectionSnapshot, isTrigger: boolean, area: SubtitleWordArea | null = null,
): void {
  const rect = isTrigger ? snapshot.anchorRect : snapshot.cardRect
  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 12
  const gap = 10
  let boxRect = box.getBoundingClientRect()
  const aboveSubtitle = area ? area.top - gap - margin : 0
  const belowSubtitle = area ? vh - margin - area.bottom - gap : 0
  const subtitleRoom = Math.max(aboveSubtitle, belowSubtitle)
  if (area && subtitleRoom >= 160 && boxRect.height > subtitleRoom) {
    box.style.maxHeight = `${Math.floor(subtitleRoom)}px`
    boxRect = box.getBoundingClientRect()
  }
  const idealLeft = isTrigger
    ? rect.right + gap
    : rect.left + Math.max(0, (rect.right - rect.left - boxRect.width) / 2)
  const left = Math.max(margin, Math.min(idealLeft, vw - boxRect.width - margin))

  // 右侧放不下时按钮移到选区下方，不压住最后几个字。
  let top = isTrigger && left >= rect.right ? rect.top - 4 : rect.bottom + gap
  if (area && aboveSubtitle >= boxRect.height) {
    top = area.top - gap - boxRect.height
  } else if (area && belowSubtitle >= boxRect.height) {
    top = area.bottom + gap
  } else if (top + boxRect.height > vh - margin) {
    const above = rect.top - boxRect.height - gap
    top = above >= margin ? above : Math.max(margin, vh - boxRect.height - margin)
  }
  box.style.left = `${Math.round(left)}px`
  box.style.top = `${Math.round(Math.max(margin, top))}px`
}
