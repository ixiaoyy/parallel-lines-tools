import type { review, Note } from './review'

export type AuditLabels = Record<Note['reason'] | 'audit' | 'reason' | 'decision' | 'line' | 'pending' | 'excluded' | 'kept', string>

/** 手动合并和规则重跑共用同一份原行审计，不能把未确认的冲突写成已决定。 */
export function auditSheet(report: ReturnType<typeof review>, labels: AuditLabels) {
  if (!report.notes.length) return
  return {
    name: labels.audit,
    headers: [labels.reason, labels.decision, labels.line, ...report.result.headers],
    rows: report.notes.map(note => [
      { value: labels[note.reason] },
      { value: note.reason === 'conflict' && report.needsDecision ? labels.pending
        : note.removed ? labels.excluded : labels.kept },
      { value: note.line }, ...note.row
    ])
  }
}
