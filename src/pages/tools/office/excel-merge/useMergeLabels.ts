import { useTranslation } from 'react-i18next'

/** 工作线程只接收报表需要的可见标签，不加载界面或访问翻译服务。 */
export function useMergeLabels() {
  const { t } = useTranslation()
  return {
    source:t('excelMerge.sourceColumn'), sheet:t('excelMerge.sheetName'), file:t('excelMerge.filename'),
    audit:t('excelMerge.audit'), reason:t('excelMerge.reason'), decision:t('excelMerge.decision'),
    line:t('excelMerge.line'), pending:t('excelMerge.pending'), excluded:t('excelMerge.excluded'),
    kept:t('excelMerge.kept'), same:t('excelMerge.same'), conflict:t('excelMerge.conflict'),
    formula:t('excelMerge.formula'), missing:t('excelMerge.missing'), cellError:t('excelMerge.cellError')
  }
}
