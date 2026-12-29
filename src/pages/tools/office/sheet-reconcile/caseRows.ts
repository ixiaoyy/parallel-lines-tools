import type { CaseSelection } from '../../../../features/file-center/caseSelection'
import type { Records } from '../../../../features/file-center/records'
import { limits } from '../excel-merge/table'
import { amountText, ReconcileError, type Reconciliation, type Rules, type Tables } from './reconcile'
import type { Lineage } from './report'
import { reasonLabel, statusLabel } from './wording'

/** 从完整核对结果取行，不读分页预览。只按组归类，重复键的左右原行不配对、不相乘。 */
export function caseRows(tables:Tables, rules:Rules, result:Reconciliation, origins:Lineage,
  selection:CaseSelection, english:boolean):Records {
  const {scope,full}=selection
  const selected=result.groups.filter(group=>scope==='issues' ? group.status!=='same' :
    scope==='unmatched' ? group.status==='onlyA' || group.status==='onlyB' : group.status===scope)
  const lang=english ? 1 : 0
  const columns=tables.map((table,side)=>full ? table.headers.map((_,i)=>i) :
    [...rules.keys,...rules.values].map(pair=>pair[side]))
  const labels=[...new Set(tables.flatMap((table,side)=>columns[side].map(i=>table.headers[i])))]
  const meta=english ? ['Case ID','Comparison status','Side','Comparison notes'] :
    ['核对编号','核对状态','来源侧','核对说明']
  // 不允许业务列覆盖核对信息，同名时只调整系统列标题。
  const headers=meta.map(name=>{
    while (labels.includes(name)) name='_'+name
    return name
  }).concat(labels)
  const count=selected.reduce((n,g)=>n+g.rows[0].length+g.rows[1].length,0)
  if (headers.length>limits.columns || count>limits.rows || count*headers.length>limits.cells)
    throw new ReconcileError('size')
  const indexes=tables.map((table,side)=>labels.map(label=>{
    const i=table.headers.indexOf(label)
    return columns[side].includes(i) ? i : -1
  }))
  const entries:Records['entries']=[]
  for (const group of selected) {
    let status=statusLabel[group.status][lang]
    if (rules.tolerance!==undefined) {
      if (group.status==='same') status=english?'Within tolerance':'阈值内'
      if (group.status==='changed') status=english?'Above tolerance':'超过阈值'
    }
    const note=group.changes.map(([a,b],i)=>{
      const left=tables[0].headers[a],right=tables[1].headers[b]
      const field=left===right ? left : left+' / '+right
      return group.amounts ? field+' · '+amountText(group.amounts.excess[i])+' > '+rules.tolerance : field
    }).concat(group.reasons.map(reason=>reasonLabel[reason][lang])).join('；')
    for (const [side,members] of group.rows.entries()) {
      const table=tables[side]
      const label=side===0 ? 'A' : 'B'
      for (const member of members) {
        const row=table.rows[member.index]
        const source=label+' · '+table.filename+' · '+(english?'Row '+member.line:'第 '+member.line+' 行')
        // 公式和错误单元格沿用原核对读取口径；即便不是对照字段，展开原行也不能声称空白就是原值。
        const diagnostics=(table.origins[member.index].diagnostics ?? []).filter(d=>columns[side].includes(d.column))
          .map(d=>table.headers[d.column]+': '+reasonLabel[d.issue][lang])
        const detail=[note,...diagnostics].filter(Boolean).join('；')
        if (detail.length>32767) throw new ReconcileError('reportSize')
        const cells=[{value:group.id},{value:status},{value:label},detail?{value:detail}:null,
          ...indexes[side].map(i=>i<0 ? null : row[i])]
        entries.push({cells,origins:origins[side]?.[member.line-2] ?? [source],
          location:{file:label+' · '+table.filename,line:member.line}})
      }
    }
  }
  return {headers,entries}
}
