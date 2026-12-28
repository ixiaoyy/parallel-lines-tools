import type { Issue, Reason, Status } from './reconcile';

export const statusLabel: Record<Status, [string, string]> = {
  same: ['一致', 'Match'], changed: ['有差异', 'Different'], onlyA: ['仅 A（可识别键）', 'A only (known keys)'],
  onlyB: ['仅 B（可识别键）', 'B only (known keys)'], review: ['待复核', 'Needs review']
};
export const reasonLabel: Record<Reason, [string, string]> = {
  duplicate: ['重复键，未配对', 'Duplicate key, not paired'],
  blankKey: ['关联键为空', 'Blank key'],
  amount: ['金额为空、无效或超出精度范围', 'Missing, invalid or out-of-range amount'],
  formula: ['公式未作数值依据', 'Formula not compared'],
  cellError: ['单元格错误', 'Cell error']
};
export const issueLabel: Record<Issue | 'timeout' | 'download', [string, string]> = {
  mapping: ['每列只能选一次。请选择 1–3 对关联键和至少一对核对字段。', 'Use each column once. Choose 1–3 key pairs and at least one comparison pair.'],
  size: ['两表合计超过 20 MiB、25,000 条数据行或 500,000 个单元格。请按相同的键范围拆分两表后再核对。', 'Both tables together must fit within 20 MiB, 25,000 data rows and 500,000 cells. Split both tables by the same key ranges.'],
  empty: ['两份表都只有列名，没有数据行。', 'Neither table has data rows.'],
  reportSize: ['完整明细超过 900,000 个导出单元格，或原文超出 Excel 单格长度。预览仍可用，请缩小相同键范围或减少对照字段。', 'The complete report exceeds 900,000 cells or a value exceeds Excel’s cell length. Preview is still available. Narrow both inputs to the same key range or compare fewer columns.'],
  timeout: ['本地处理超时，未生成结果。请缩小两表的相同键范围后重试。', 'Local processing timed out. No result was generated. Retry with smaller matching key ranges.'],
  download: ['浏览器未能准备下载。结果仍可查看，请重试导出。', 'The browser could not prepare the download. Results remain available; retry export.'],
  unexpected: ['未能完成核对，请检查表格并重试。', 'Could not complete reconciliation. Check the tables and try again.']
};
