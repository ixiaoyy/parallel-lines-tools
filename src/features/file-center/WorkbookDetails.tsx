import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, IconButton, LinearProgress, Stack } from '@mui/material'
import Close from '@mui/icons-material/Close'
import { useTranslation } from 'react-i18next'
import Preview from '../../pages/tools/office/excel-merge/Preview'
import type { SheetData } from '../../pages/tools/office/excel-merge/service'

type Section = {name:string; sheet:SheetData}

/** 仅打开时读回该条消息的成品，关闭即释放表格；新回答不改变旧版本的预览。 */
export default function WorkbookDetails({file,close}: {file:File; close:()=>void}) {
  const { t, i18n } = useTranslation()
  const zh = i18n.resolvedLanguage === 'zh'
  const [sections, setSections] = useState<Section[] | null>()
  useEffect(() => {
    const worker = new Worker(new URL('./workbookPreview.worker.ts', import.meta.url), {type:'module'})
    const timer = setTimeout(() => finish(null), 120000)
    function dispose() {
      clearTimeout(timer)
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      worker.terminate()
    }
    function finish(data:Section[] | null) {
      dispose()
      setSections(data)
    }
    worker.onmessage = event => finish(event.data)
    worker.onerror = worker.onmessageerror = () => finish(null)
    worker.postMessage(file)
    return dispose
  },[file])

  return <Dialog open onClose={close} fullWidth maxWidth="md" aria-label={file.name}
    PaperProps={{sx:{m:{xs:1,sm:3},width:'100%'}}}>
    <DialogTitle sx={{display:'flex',alignItems:'center',justifyContent:'space-between',overflowWrap:'anywhere'}}>
      {file.name}
      <IconButton onClick={close} aria-label={zh ? '关闭' : 'Close'}><Close/></IconButton>
    </DialogTitle>
    <DialogContent sx={{px:{xs:1.5,sm:3}}}>
      {sections === undefined ? <LinearProgress/> : !sections ? <p role="alert">{t('excelMerge.errors.unexpected')}</p> :
        <Stack spacing={3} className="row-report">
          {sections.map(({name,sheet}) => <Preview key={name} title={name} sheet={sheet}/>)}
        </Stack>}
    </DialogContent>
  </Dialog>
}
