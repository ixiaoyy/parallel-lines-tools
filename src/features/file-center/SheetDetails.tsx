import { Dialog, DialogContent, DialogTitle, IconButton, LinearProgress, Typography } from '@mui/material'
import Close from '@mui/icons-material/Close'
import { useTranslation } from 'react-i18next'
import { useSheetReconcile } from '../../pages/tools/office/sheet-reconcile/useSheetReconcile'
import { Preview } from '../../pages/tools/office/sheet-reconcile/Preview'
import { issueLabel } from '../../pages/tools/office/sheet-reconcile/wording'
import type { SheetInspection } from './checkSheets'

/** 只读复核对话里的某次结果，不在预览中再次配置字段或执行导出。 */
export default function SheetDetails({ source, close }: { source: SheetInspection; close(): void }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage === 'zh' ? 0 : 1
  const msg = (zh: string, en: string) => language === 0 ? zh : en
  const { failure, result, view, busy, request } = useSheetReconcile(source)
  const error = !failure ? null : failure.kind === 'invalidFile'
    ? failure.side + ' · ' + t(`excelMerge.errors.${failure.issue}`, failure.detail)
    : issueLabel[failure.issue][language]
  return <Dialog open onClose={close} maxWidth="md" fullWidth aria-labelledby="sheet-detail-title"
    PaperProps={{ sx: { m: { xs: 1, sm: 3 }, width: '100%' } }}>
    <DialogTitle id="sheet-detail-title" sx={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
      {msg('核对明细','Reconciliation details')}
      <IconButton aria-label={msg('关闭','Close')} onClick={close}><Close/></IconButton>
    </DialogTitle>
    <DialogContent sx={{ px: { xs: 1.5, sm: 3 } }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb:2, overflowWrap:'anywhere' }}>
        A · {source.files[0].name}　 B · {source.files[1].name}
        {source.rules.tolerance !== undefined && msg('　允许差额：','　Tolerance: ') + source.rules.tolerance}
      </Typography>
      {busy && <LinearProgress/>}
      {error ? <Typography role="alert" color="error">{error}</Typography> : result && view &&
        <Preview result={result} {...view} source={source} busy={busy} request={request} msg={msg} language={language}/>}
    </DialogContent>
  </Dialog>
}
