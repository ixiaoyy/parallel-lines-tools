import { recordExecutor, type Command } from './records'

const run = recordExecutor()
// 每个任务独占工作线程，主线程逐步等待。异常不回传原件、表头和内容。
self.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    self.postMessage(await run(data))
  } catch {
    self.postMessage(null)
  }
}
