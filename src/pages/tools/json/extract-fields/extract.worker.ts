import type { Mode } from './rules';
import { extract, ExtractionError, type ExtractionRow, type Problem } from './service';

export type Request = { source: string; mode: Mode; fields: string };
export type Result = { rows: ExtractionRow[] } | { error: Problem | 'failed' };

// 每次只接受明确提交的快照。失败只返回错误类别，不记录用户原文。
self.onmessage = ({ data }: MessageEvent<Request>) => {
  let response: Result;
  try {
    response = { rows: extract(data.source, data.mode, data.fields) };
  } catch (error) {
    response = {
      error: error instanceof ExtractionError ? error.code :
        error instanceof RangeError ? 'tooDeep' : 'failed'
    };
  }
  self.postMessage(response);
};
