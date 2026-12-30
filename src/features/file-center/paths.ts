export const centerId = 'file-center'
export const centerHref = '/?view=files'
export const publicCenterUrl = 'https://tools.pingxingxian.space'+centerHref
export const legacyCompression = 'image-generic/compress'
export const legacyMerge = 'pdf/merge-pdf'
export const legacySplit = 'pdf/split-pdf'
export const legacySheet = 'office/excel-merge'
export const legacyDocuments = 'office/document-compare'
export const legacyTranslation = 'office/document-translate'
export const legacyCheck = 'office/sheet-reconcile'

/** 只在读取层归并旧收藏；浏览时不改写用户本地记录。 */
export function bookmarkId(path: string) {
  return path === legacyTranslation || path === legacyDocuments || path === legacyCompression || path === legacyMerge || path === legacySplit || path === legacyCheck || path === legacySheet ? centerId : path
}
