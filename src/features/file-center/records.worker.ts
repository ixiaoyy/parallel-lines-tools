import { MergeError } from '../../pages/tools/office/excel-merge/table'
import { recordExecutor, type Command } from './records'

const run = recordExecutor()
// 每个任务独占工作线程，主线程逐步等待。异常不回传原件、表头和内容。
self.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    self.postMessage(await run(data))
  } catch (error) {
    // 只在本机界面还原原有表格错误位置；跨站运行页不把这些字段带进模型请求。
    self.postMessage(error instanceof MergeError ? {issue:error.issue, detail:error.detail} : null)
  }
}
