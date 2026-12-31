/** 扩展主面板和影子浮窗共用的线性图标，路径均为内置常量。 */
function icon(shape: string): string {
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape + '</svg>'
}
export const POINTER = icon('<path d="M5 3l15 10-7 1-4 7z"/>')
export const SWAP = icon('<path d="M7 8h14l-4-4M17 16H3l4 4"/>')
export const SCAN = icon('<path d="M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3"/>')
export const CC = icon('<rect x="1.5" y="4" width="21" height="16" rx="4"/><path d="M10 10a3 3 0 1 0 0 4m8-4a3 3 0 1 0 0 4"/>')
export const BOOK = icon('<path d="M12 6C9 4 5 4 2 5v15c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v15M15 5v8l2-2 2 2V5"/>')
export const TRAY = icon('<path d="M2 13l4-9h12l4 9v6q0 1-1 1H3q-1 0-1-1zm0 0h6l2 3h4l2-3h6"/>')
export const SHINE = icon('<path d="M12 2c1.5 6.5 3.5 8.5 10 10-6.5 1.5-8.5 3.5-10 10-1.5-6.5-3.5-8.5-10-10C8.5 10.5 10.5 8.5 12 2z"/>')
export const SPEAK = icon('<path d="M3 9v6h4l5 5V4L7 9zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>')
export const PIN = icon('<path d="M14 3l7 7-3 1-4 4v5L4 10h5l4-4zM9 15l-6 6"/>')
export const STAR = icon('<path d="m12 2 3.2 6.5 7.1 1-5.1 5 1.2 7-6.4-3.3-6.4 3.3 1.2-7-5.1-5 7.1-1z"/>')
export const COMPARE = icon('<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M12 4v16"/>')
export const MORE = icon('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>')
