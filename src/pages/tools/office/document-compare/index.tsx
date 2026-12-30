import { Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material'
import Close from '@mui/icons-material/Close'
import { scope, type Batch } from './report'
import Differences from './Differences'
import DocumentLicenses from '../../../../features/documents/DocumentLicenses'

/** 复核选中的历史版本；关闭预览不改变当前基准和附件。 */
export default function DocumentDetails({batch,zh,close}:{batch:Batch;zh:boolean;close():void}) {
  return <Dialog open onClose={close} maxWidth="lg" fullWidth aria-labelledby="document-detail-title"
    PaperProps={{sx:{m:{xs:1,sm:3},width:'100%'}}}>
    <DialogTitle id="document-detail-title" sx={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
      {zh?'原文对照':'Source comparison'}
      <IconButton aria-label={zh?'关闭':'Close'} onClick={close}><Close/></IconButton>
    </DialogTitle>
    <DialogContent sx={{px:{xs:1.5,sm:3}}}>
      <Differences batch={batch} zh={zh}/>
      <Typography variant="body2" color="text.secondary" sx={{my:2}}>{scope(zh,batch.normalize)}</Typography>
      <DocumentLicenses zh={zh}/>
    </DialogContent>
  </Dialog>
}
