import { readSnapshot } from './readSnapshot'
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
    const request=new AbortController()
    void readSnapshot(file,request.signal).then(data=>{
      if (!request.signal.aborted) setSections(data)
    },()=>{
      if (!request.signal.aborted) setSections(null)
    })
    return ()=>request.abort()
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
