import type { Plan } from './intent'
import type { RecordStep } from './recordStep'

type Collect = Extract<RecordStep, {op:'collect'}>
type Pair = NonNullable<Collect['align']>[number]

/** 只直接处理指定某一份原件的明确改列。列名带标点时可用「」逐字引用。 */
function correction(value: string): Pair | undefined {
  const english = /^File (\d{1,2}):\s*([^→]+)→([^→]+)$/i.exec(value.trim())
  if (english) value = '第' + english[1] + '份的「' + english[2].trim() + '」对应「' + english[3].trim() + '」'
  const match = /^(?:请)?(?:把|将)?第(\d{1,2}|[一二两三四五六七八九十])(?:份|张|个)(?:表格?|文件)?的?\s*(?:「([^」]+)」|([\p{L}\d_. -]+?))\s*(?:对应到?|改为|改成|对齐到|→)\s*(?:「([^」]+)」|([\p{L}\d_. -]+))$/u.exec(value.trim())
  if (!match) return
  const slot = Number(match[1]) || '〇一二三四五六七八九十'.indexOf(match[1].replace('两','二'))
  const before = (match[2] ?? match[3]).trim(), after = (match[4] ?? match[5]).trim()
  if (slot < 1 || slot > 20 || !before || !after || before.length > 160 || after.length > 160 ||
      /然后|并且|去重|筛选|合并|排除|排序|发送|再按|对应|改为|改成/.test((match[3] ?? '') + (match[5] ?? ''))) return
  return ['f' + slot, before, after]
}

/** 修改原计划中的输入映射，不对上一版导出件再做合并；不复制冲突回答。 */
export function reviseAlignment(text: string, previous?: Plan, missing?: [string,string]): Plan | undefined {
  if (!previous || previous.steps.some(s => s.from.includes('last'))) return
  if (!/对应|改为|改成|对齐到|→/.test(text)) return
  const requested = text.trim().replace(/[。!！]$/, '').split(/[，,;；](?![^「]*」)/).map(correction)
  if (requested.length > 20 * 100 || requested.some(pair => !pair)) return
  // 一次只替换一处没有匹配到的旧映射；其余映射保持不变。
  if (missing && (requested.length !== 1 || requested[0]?.[0] !== missing[0])) return
  const steps = [...previous.steps]
  const seen = new Set<string>()
  for (const pair of requested as Pair[]) {
    const [ref, before, after] = pair
    const key = ref + ':' + before
    if (seen.has(key)) return
    seen.add(key)
    // 同一原件多次作为输入时，不能猜测用户想修改哪一支。
    const uses = steps.flatMap((step,i) => step.from.includes(ref) ? [i] : [])
    const index = uses[0], step = steps[index]
    if (uses.length !== 1 || step.op !== 'collect') return
    const align = (step.align ?? []).filter(([id, name]) => id !== ref ||
      (name !== before && !(missing?.[0] === id && name === missing[1])))
    if (before !== after) align.push(pair)
    else if (align.length === (step.align?.length ?? 0)) return
    if (align.some(([id,name,target]) => id === ref && name !== before && target === after)) return
    steps[index] = align.length ? { ...step, align } : { op:'collect',from:step.from }
  }
  return { steps }
}
