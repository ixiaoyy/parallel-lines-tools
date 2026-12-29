import { Navigate, useLocation } from 'react-router-dom'
import type { DefinedTool } from '../../tools/defineTool'
import { deskPages } from '../../pages/tools/pdf/split-pdf/selection'
import { centerHref, centerId } from './paths'

/** 目录、搜索和收藏只有这一项。旧名称只用于查找，不能成为独立操作卡。 */
export const fileCenterEntry: DefinedTool = {
  path: centerId, type: 'office', alternativeCategories: ['pdf'], icon: 'material-symbols:folder-open-outline-rounded',
  name: 'pdf:fileCenter.title', description: 'pdf:fileCenter.description', shortDescription: 'pdf:fileCenter.description',
  keywords: ['文件处理', '文件处理中心', 'PDF', '合并 PDF', '拆分 PDF', 'PDF合并', 'PDF拆分', '合并PDF', '拆分PDF',
    '数据核对', '两表数据核对', '两表比对', '对账', 'Excel', 'CSV', 'compare spreadsheet', 'reconcile', 'sheet-reconcile',
    '选页', '提取页码', '拼接', 'merge pdf', 'split pdf', 'combine', 'extract pages', 'merge-pdf', 'split-pdf'],
  userTypes: ['generalUsers'],
  component: () => <Navigate replace to={centerHref} />
}

/** 旧地址只识别原来的页码协议。其他 URL 参数和任意指令都不带入对话。 */
export function LegacyPdfEntry({ merge }: { merge?: boolean }) {
  const { hash } = useLocation()
  const pages = merge ? '' : deskPages(hash)
  return <Navigate replace to={centerHref} state={{ merge: !!merge, pages }} />
}
