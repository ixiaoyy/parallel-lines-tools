import type { Plan } from './intent'
import { readFileRecipe, readSheetRecipe, type JsonRecipe, type SheetRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'

type Slots = SheetRecipe['slots']

/** 仅投影 v1 能无损表达的完整表格计划。表头来自实际读取，不保存文件名、行值、对话或取舍答案。 */
export function projectRecipe(plan: Plan, formats: string[], headers: Map<string, string[]>): SheetRecipe | undefined {
  const last = plan.steps.at(-1)
  if (last?.op !== 'export' || last.as !== 'xlsx' || !formats.every(type => type === 'csv' || type === 'xlsx')) return
  const slots = new Map<string, { ref: string; columns: Slots[number] }[]>()
  for (const [index] of formats.entries()) {
    const ref = 'f' + (index + 1)
    const from = headers.get(ref)
    if (!from) return
    slots.set(ref, [{ ref, columns:{ from, to:from } }])
  }

  let key = '', trim = false
  for (const [i, step] of plan.steps.slice(0, -1).entries()) {
    const inputs = step.from.map(ref => slots.get(ref))
    if (inputs.some(value => !value)) return
    let next = inputs.flatMap(value => value!)
    if (step.op === 'rename') {
      const changes = new Map(step.columns)
      next = next.map(({ref, columns}) => ({
        ref, columns: { from:columns.from, to:columns.to.map(name => changes.get(name) ?? name) }
      }))
    } else if (step.op === 'tidy') {
      // 原规则只能对整批在合并后处理一次。分支去重与整批去重不可互换。
      if (i !== plan.steps.length - 2) return
      key = step.key
      trim = step.trim
    } else if (step.op === 'collect') {
      // 写入与执行时相同的逐份对应关系；槽位原列名依旧用于换件核对。
      if (step.align) next = next.map(({ref,columns}) => {
        const map = new Map(step.align!.filter(([id]) => id === ref).map(([,name,target]) => [name,target]))
        return {ref,columns:{from:columns.from,to:columns.to.map(name => map.get(name) ?? name)}}
      })
    } else return
    slots.set('s' + (i + 1), next)
  }
  const output = slots.get(last.from[0])
  if (!output || output.length !== formats.length || output.some(({ ref }, i) => ref !== 'f' + (i + 1))) return
  return readSheetRecipe({
    type:'pingx-excel-merge-v1', slots:output.map(item => item.columns), key, trim, conflict:'ask'
  }) ?? undefined
}

/** 从确实交付的单份 JSON 构造完整规则。只接受取列和改名，不允许丢弃任何筛选、删除或分支步骤。 */
export function projectJsonRecipe(plan:Plan,source:import('./jsonRows').JsonSource):JsonRecipe|undefined {
  const first=plan.steps[0], end=plan.steps.at(-1)
  if (first?.op!=='json' || first.from.length!==1 || first.from[0]!=='f1' || end?.op!=='export') return
  let columns=source.columns.slice()
  for (let i=1;i<plan.steps.length;i++) {
    const step=plan.steps[i]
    if (step.from.length!==1 || step.from[0]!=='s'+i) return
    if (step.op==='pick') {
      const byName=new Map(columns.map(pair=>[pair[1],pair]))
      if (!step.fields.every(name=>byName.has(name))) return
      columns=step.fields.map(name=>byName.get(name)!)
    } else if (step.op==='rename') {
      const names=new Map(step.columns)
      columns=columns.map(([path,label])=>[path,names.get(label)??label])
      if (new Set(columns.map(pair=>pair[1])).size!==columns.length) return
    } else if (step!==end) return
  }
  const recipe=readFileRecipe({type:'pingx-json-export-v1',each:source.each,columns,as:end.as})
  return recipe?.type==='pingx-json-export-v1' ? recipe : undefined
}
