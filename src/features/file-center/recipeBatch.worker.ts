import { MergeError } from '../../pages/tools/office/excel-merge/table'
import { recipeBatch, type ReplayRequest } from './recipeBatch'

const run = recipeBatch()
// 只交回本机可展示的错误类别和位置，不传递堆栈或异常对象。
self.onmessage = async ({ data }: MessageEvent<ReplayRequest>) => {
  try { self.postMessage(await run(data)) }
  catch (error) {
    self.postMessage(error instanceof MergeError ? {kind:'error', issue:error.issue, detail:error.detail} : {kind:'error'})
  }
}
