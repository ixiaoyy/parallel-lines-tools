/** 网络响应、查词结果和复制状态可能赶在按下和松开之间，保留这次操作的原始目标直到点击完成。 */
export function protectPress(root: HTMLElement) {
  let active: AbortController | null = null
  const updates = new Set<() => void>()
  // 跳转或结束字幕时原按钮已经无效，不执行排队中的旧画面。
  const cancel = () => {
    active?.abort()
    active = null
    updates.clear()
  }
  const finish = () => {
    const batch = Array.from(updates)
    cancel()
    for (const draw of batch) draw()
  }
  root.addEventListener('pointerdown', event => {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0) return
    if (!(event.target instanceof Element) ||
        !event.target.closest('button, .px-card-head, .px-word-head')) return
    active?.abort()
    const press = new AbortController()
    active = press
    const options = { capture: true, signal: press.signal }
    const release = (end: PointerEvent) => {
      if (event.pointerId !== end.pointerId) return
      // 松开后的同一轮 click 仍需交付给按下时的元素。
      window.setTimeout(() => { if (active === press) finish() }, 0)
    }
    // 目标按钮已处理 click，立即恢复渲染；拖出按钮或取消手势时由上面的释放逻辑收尾。
    root.addEventListener('click', finish, { signal: press.signal })
    window.addEventListener('pointerup', release, options)
    window.addEventListener('pointercancel', release, options)
    // 指针在浏览器原生视频控件上松开时网页收不到 pointerup；再次移回即可结束等待。
    window.addEventListener('pointermove', move => {
      if (move.isTrusted && !move.buttons) release(move)
    }, options)
    window.addEventListener('blur', finish, { signal: press.signal })
  }, true)
  const afterPress = (draw: () => void) => {
    if (active) updates.add(draw)
    else draw()
  }
  return Object.assign(afterPress, { cancel })
}
