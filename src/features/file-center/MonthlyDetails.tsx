import { lazy, Suspense, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, IconButton, LinearProgress } from '@mui/material'
import Close from '@mui/icons-material/Close'
import type { Analysis } from '../../pages/tools/office/excel-merge/analysis/monthly'

// 只延后加载图表，查看按钮须在对话滚到底部前占好位置。
const Report = lazy(() => import('../../pages/tools/office/excel-merge/analysis/Report'))

/** 每版成品各自持有说明草稿与授权状态。关闭再打开不会清除已经提交的标记。 */
export default function MonthlyDetails({data, zh}: {data:Analysis; zh:boolean}) {
  const [open, setOpen] = useState(false)
  const [visited, setVisited] = useState(false)
  const close = () => setOpen(false)
  return <>
    <button type="button" className="fc-preview" onClick={() => {setVisited(true); setOpen(true)}}>
      {zh ? '查看月报和原行' : 'Review report and sources'}
    </button>
    {visited && <Dialog open={open} onClose={close} keepMounted maxWidth="md" fullWidth
      aria-label={zh ? '月度报告' : 'Monthly report'} PaperProps={{sx:{m:{xs:1,sm:3},width:'100%'}}}>
      <DialogTitle sx={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        {zh ? '月度报告' : 'Monthly report'}
        <IconButton onClick={close} aria-label={zh ? '关闭' : 'Close'}><Close/></IconButton>
      </DialogTitle>
      <DialogContent sx={{px:{xs:1.5,sm:3}}}>
        <Suspense fallback={<LinearProgress/>}><Report data={data} zh={zh}/></Suspense>
      </DialogContent>
    </Dialog>}
  </>
}
