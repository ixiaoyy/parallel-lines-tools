import { documentKeywords } from '../../pages/tools/office/document-compare/meta'
import { Navigate, useLocation } from 'react-router-dom'
import type { DefinedTool } from '../../tools/defineTool'
import { readDeskCompressionPreset } from '../../pages/tools/image/generic/compress/deskPreset'
import { readPreset } from '../../pages/tools/office/excel-merge/review'
import { deskPages } from '../../pages/tools/pdf/split-pdf/selection'
import { centerHref, centerId } from './paths'
import { translationKeywords, translationTarget } from './translationIntent'

/** 目录、搜索和收藏只有这一项。旧名称只用于查找，不能成为独立操作卡。 */
export const fileCenterEntry: DefinedTool = {
  path: centerId, type: 'office', alternativeCategories: ['pdf','image-generic'], icon: 'material-symbols:folder-open-outline-rounded',
  name: 'pdf:fileCenter.title', description: 'pdf:fileCenter.description', shortDescription: 'pdf:fileCenter.description',
  keywords: ['文件处理', '文件处理中心', 'PDF', '合并 PDF', '拆分 PDF', 'PDF合并', 'PDF拆分', '合并PDF', '拆分PDF',
    ...documentKeywords, ...translationKeywords,
    '数据核对', '两表数据核对', '两表比对', '对账', 'Excel', 'CSV', 'compare spreadsheet', 'reconcile', 'sheet-reconcile',
    'Excel 按表头合并', '按表头合并', '合并 Excel', 'Excel合并', 'xlsx', 'CSV 合并', '表格清洗', '月报', '月度销售分析',
    '图表报告', 'monthly report', '按手机号去重', 'merge csv', 'deduplicate', '多表合并', '批量合并表格',
    'combine spreadsheets', 'merge xlsx', 'excel-merge',
    '图片压缩','压缩图片','照片压缩','压图','缩小照片','JPEG','PNG','WebP','image compression','compress images','reduce','quality',
    '选页', '提取页码', '拼接', 'merge pdf', 'split pdf', 'combine', 'extract pages', 'merge-pdf', 'split-pdf'],
  userTypes: ['generalUsers'],
  component: () => <Navigate replace to={centerHref} />
}

/** 兼容旧语言深链，只进入同一文件中心草稿，不带任务执行许可。 */
export function LegacyTranslationEntry() {
  const { hash } = useLocation()
  const target = translationTarget(hash)
  return <Navigate replace to={centerHref + '#desk-translation-v1' + (target ? '?target='+target : '')}/>
}

/** 旧地址只识别原来的页码协议。其他 URL 参数和任意指令都不带入对话。 */
export function LegacyPdfEntry({ merge }: { merge?: boolean }) {
  const { hash } = useLocation()
  const pages = merge ? '' : deskPages(hash)
  return <Navigate replace to={centerHref} state={{ merge: !!merge, pages }} />
}

/** 旧地址仅保留已验证的预填协议；原规则仍由工作台专用端口交接，不从 URL 读规则内容。 */
export function LegacySheetEntry() {
  const { hash } = useLocation()
  if (hash === '#desk-sheet-recipe-v1' || hash === '#desk-monthly-v1')
    return <Navigate replace to={centerHref + hash} />
  const preset = readPreset(hash)
  if (preset.desk) return <Navigate replace to={centerHref + (preset.invalid ? '#desk-sheet-v1' : hash)} />
  return <Navigate replace to={centerHref} state={{ sheets:true }} />
}

/** 只允许原来的三个参数进入中心；不带入任意指令，也不在打开旧链接时执行。 */
export function LegacyCompressionEntry() {
  const {hash}=useLocation()
  const preset=readDeskCompressionPreset(hash,16384)
  if (preset.kind==='none') return <Navigate replace to={centerHref} state={{compress:true}}/>
  return <Navigate replace to={centerHref+(preset.kind==='ready' ? hash : '#desk-image-v1')}/>
}
