export const centerId = 'file-center'
export const centerHref = '/?view=files'
export const legacyMerge = 'pdf/merge-pdf'
export const legacySplit = 'pdf/split-pdf'
export const legacySheet = 'office/excel-merge'
export const legacyCheck = 'office/sheet-reconcile'

/** 只在读取层归并旧收藏；浏览时不改写用户本地记录。 */
export function bookmarkId(path: string) {
  return path === legacyMerge || path === legacySplit || path === legacyCheck || path === legacySheet ? centerId : path
}
