import type { Binding } from './fieldBinding'
import { monthlyReply, type MonthlyStep } from './monthlyIntent'
import type { Plan } from './intent'
import type { Choice, Conflict, Resolution } from './tidyRows'

export type PendingMerge = {
  plan: Plan; index: number; page: number; choices: Record<number, Resolution>
  json?: {move?:import('./jsonRows').Relocation;kind:'each'|'field';field?:number;suggestion?:string;unmatched?:boolean}
  // 仅保存当前对话中已编码且只差大小未达标的完整一批，不自动发布为正式成品。
  offer?: {file:File; photos:import('./fileVersions').PhotoOutput[]; details?:string[]; text:string}
  imageFailure?: import('./imageRepair').ImageFailure
  jpeg?:true; binding?: Binding; blank?:string[]; alignment?: [string,string]; missingKey?: boolean; monthly?: MonthlyStep
}
export type Answers = { choices: PendingMerge['choices']; focus?: number; page?: number }

/** 只把整句确认当作对当前预览的导出授权，不截掉额外要求。 */
export function confirmsExport(text: string) {
  return /^(?:(?:确认)?(?:导出|下载|生成)(?:结果|文件|表格|Excel)?[。!！]?|export)$/i.test(text.trim())
}

/** 只接受当前对话里的明确取舍，最新时间和上传顺序不是同一个条件。翻页不表示确认。 */
export function decisionFor(text: string) {
  const reply = text.normalize('NFKC').trim().replace(/\s/g, '').replace(/[。!]+$/, '')
  if (/^(取消|算了|停止|不要了|cancel)$/i.test(reply)) return 'cancel'
  if (/^(下一页|下一批冲突|next)$/i.test(reply)) return 'next'
  if (/^(上一页|previous)$/i.test(reply)) return 'back'
  const action = reply.replace(/^(?:冲突(?:的|行|时)?|每组|请|帮我)+/, '')
  if (/^(?:保留冲突组全部行|都保留|全部保留|保留全部|全保留|keepall)$/i.test(action)) return 'all'
  if (/^(?:(?:都|只)?(?:留|保留|取|要)?第一(?:条|行|个)|以第一(?:条|行)为准|保留首行|keepfirst)$/i.test(action)) return 'first'
  if (/^(?:(?:都|只)?(?:留|保留|取|要)?最后一(?:条|行|个)|以最后一(?:条|行)为准|保留末行|keeplast)$/i.test(action)) return 'last'
}

/** 跨窗接续时重新验证每个已确认步骤的位置；计划不包含答案，换批重跑必须重新判断。 */
export function answerFor(pending: PendingMerge, plan: Plan, text: string): Answers {
  const { index, page, choices } = pending
  if (!Number.isInteger(index) || plan.steps[index]?.op !== (pending.monthly ? 'monthly' : 'tidy') || !Number.isSafeInteger(page) || page < 0 ||
      !choices || typeof choices !== 'object' || Array.isArray(choices) ||
      Object.entries(choices).some(([key, choice]) => !/^[0-7]$/.test(key) || Number(key) >= index ||
        plan.steps[Number(key)]?.op !== 'tidy' || !['first','last','all'].includes(choice))) {
    throw new Error('invalid_file_action')
  }
  if (pending.monthly) {
    const step = plan.steps[index]
    if (step.op !== 'monthly') throw new Error('invalid_file_action')
    plan.steps[index] = monthlyReply(text, step, pending.monthly) ?? step
    return { choices }
  }
  const action = decisionFor(text)
  if (pending.missingKey) {
    // 用户直接回复列名即可补齐这一处，不重建或丢掉前后的筛选、对齐和交付步骤。
    const step = plan.steps[index]
    const key = text.trim().replace(/^按照?\s*(.+?)\s*去重$/, '$1').replace(/^「(.+)」$/, '$1').trim()
    if (step.op === 'tidy' && key && key.length <= 160 && !/[\r\n]/.test(key)) {
      plan.steps[index] = { ...step, key }
    }
    return { choices }
  }
  if (action === 'first' || action === 'last' || action === 'all') return { choices:{ ...choices, [index]:action } }
  return { choices, focus:index, page: action === 'next' ? page + 1 : action === 'back' ? Math.max(0, page - 1) : page }
}

/** 同一任务可能在不同分支分别遇到冲突，不能把一处决定套给所有分支。 */
export function choiceAt(answers: Answers, index: number): Choice {
  return { policy:answers.choices[index], page:answers.focus === index ? answers.page : undefined }
}

/** 每页只展示本批真实位置和差异，不把材料拼入模型上下文。 */
export function askConflict(conflict: Conflict, plan: Plan, index: number, answers: Answers, english?: boolean) {
  const { page, pages, count, details } = conflict
  const step = plan.steps[index]
  const key = step.op === 'tidy' ? step.key : ''
  const more = pages > 1 ? (english ? ' Page ' + (page + 1) + '/' + pages + '. Say next or previous.'
    : '第 ' + (page + 1) + '/' + pages + ' 页，可继续说上一页或下一页。') : ''
  return {
    text: (english ? count + ' conflicting groups. Keep first, keep last, or keep all in each group?'
      : '有 ' + count + ' 组「' + key + '」相同但内容不同。按材料和行的先后顺序，每组保留第一条、最后一条，还是全部保留？') + more,
    details,
    pending: { plan, index, page, choices:answers.choices }
  }
}
