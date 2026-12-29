import type { JsonStep, Clarification, Problem } from './jsonRows'
import { projectColumns } from './recordRevision'
import type { Plan } from './intent'
import type { PendingMerge } from './mergeDecision'

const fields = (text:string) => text.split(/[、,，]/).map(name=>name.trim())
const sheet = /^(?:(?:请)?(?:帮我|给我)?(?:将|把)?(?:这份|这个)?\s*json\s*(?:文件|数据)?)?\s*(?:转(?:成|为|换成|换为)?|导出(?:为|成)?|做成|整理成|生成)\s*(?:一份|一个)?\s*(?:excel|xlsx)(?:表格?|文件)?$/i
const per = /^(?:按|每(?:个|条|项|笔|件)?)(.+?)(?:一条|为一行|占一行|各一行|一行)$/
const literal = (name:string) => !!name && name.length <= 160 && !/[\r\n，,、；;？?]|然后|排除|包含|发送|去重|筛选|以及|并且|按月|只要|每条|一行|导出|排序/.test(name)

/** 只在整句明确指定原件、列和行层级时直出。未说明结构时由本机按整份文件判断。 */
export function jsonPlan(text:string, formats:string[], previous?:Plan):Plan|undefined {
  const single = formats.length === 1 && formats[0] === 'json'
  if (!single && previous?.steps.at(-1)?.op !== 'export') return
  const request = text.trim().replace(/[。!！]$/,'').replace(/^(?:请)?(?:帮我|给我)?(?:把|将)?(?:这份|这个)?\s*/,'')
  const parts = request.split(/[，,；;]\s*(?=每|按|转|整理成|导出|生成|只保留|提取|只要)/)
  let each = '', goal = false
  let names:string[]=[]
  for (const part of parts) {
    if (sheet.test(part)) { goal=true; continue }
    const target = per.exec(part)
    if (target && !each && literal(target[1])) { each=target[1]; continue }
    const selection = /^(?:从\s*json\s*(?:文件|数据)?(?:中|里)?)?(?:提取|只保留|只要)(.+)$/i.exec(part)
    if (!selection || names.length) return
    if (/的|包含|不含|不是|排除|大于|小于|等于|[=<>]/.test(selection[1])) return
    names=fields(selection[1])
    if (previous) {
      // 仅在已确认的名字中无歧义时拆连接词，不拆「收入和支出」这类完整列名。
      const known = new Set(previous.steps.flatMap(step => step.op==='json' ? step.columns.map(pair=>pair[1])
        : step.op==='pick' ? step.fields : step.op==='rename' ? step.columns.map(pair=>pair[1]) : []))
      names=names.flatMap(name=>{
        const parts=name.split(/以及|和|与/).map(item=>item.trim())
        return !known.has(name) && parts.every(item=>known.has(item)) ? parts : [name]
      })
    }
    if (/为|满足|状态是|以.+开头/.test(part)) return
    if (names.length>100 || !names.every(literal) || new Set(names).size !== names.length) return
  }
  if (!goal && !previous) return
  const columns:[string,string][] = names.map(name=>[name,name])
  if (previous) {
    const steps=previous.steps.slice()
    const first=steps[0]
    if (each && (!single || first?.op!=='json')) return
    if (first?.op==='json' && single) {
      // 保留业务列名到原始路径的映射。新增列先加入读取，筛选和投影继续沿用原来的顺序。
      const mapped=first.columns.slice()
      if (mapped.length && !steps.some(step=>step.op==='rename' || step.op==='collect' || step.op==='tidy' || step.op==='unique')) {
        for (const name of names) {
          if (!mapped.some(pair=>pair[1]===name)) {
            if (mapped.some(pair=>pair[0]===name) || mapped.length===100) return
            mapped.push([name,name])
          }
        }
      }
      steps[0]={...first,each:each || first.each,columns:mapped}
    }
    return projectColumns({steps},names,goal ? 'xlsx' : undefined)
  }
  return {steps:[{op:'json',from:['f1'],each,columns},{op:'export',from:['s1'],as:'xlsx'}]}
}

/** 问题只带可用路径，不把样本值带进会话或授权请求。 */
export function jsonQuestion(ask:Clarification,step:JsonStep,en?:boolean,suggestion?:string,delivery?:string[]) {
  if (ask.move) {
    const group=step.each.split('.').at(-1)!.replaceAll('[]','')
    const text=en ? 'The structure changed. Continue with one row per '+group+' record?' :
      '新文件的层级变了。仍然每条「'+group+'」记录导出一行吗？'
    return delivery ? {text,details:[(en?'Output columns: ':'导出列：')+delivery.join('、')]} : {text}
  }
  const field=step.columns[ask.field ?? -1]?.[0]
  if (suggestion) return {text:en ? 'Does '+suggestion+' mean '+(field || step.each)+'?' :
    '你说的「'+(field || step.each)+'」是文件里的「'+suggestion+'」吗？', details:ask.names}
  if (ask.names.length > 1 && ask.names.length <= 5 && ask.names.join('').length <= 120) {
    const names = ask.names.map(name=>'「'+name+'」')
    const choices = names.slice(0,-1).join('、') + '还是' + names.at(-1)
    if (!en) return {text: ask.kind==='each' ? '导出的每一行代表'+choices+'？' : '你说的「'+field+'」是'+choices+'？'}
  }
  const text=ask.kind==='each'
    ? en ? 'Which list should provide one row per item?' : '你希望每行对应哪一组记录？'
    : en ? 'Which field corresponds to '+field+'?' : '「'+field+'」对应原文件里的哪个字段？'
  return {text, details:ask.names}
}

/** 只修改上次追问的那一步。原字段的输出名保持不变，供后续操作引用。 */
export function jsonReply(plan:Plan,pending:PendingMerge,text:string):Plan {
  const step=plan.steps[pending.index], question=pending.json
  if (!question || step?.op!=='json') throw new Error('invalid_file_action')
  if (question.move && /^(?:对|是|是的|确认|没错|可以|yes)[。!！]?$/i.test(text.trim())) {
    const {oldBase,newBase}=question.move
    const move=(path:string)=>newBase+path.slice(oldBase.length)
    step.each=move(step.each)
    step.columns=step.columns.map(([name,title])=>[move(name),title])
    return plan
  }
  const reply=question.suggestion && /^(?:对|是|是的|确认|没错|可以|yes)[。!！]?$/i.test(text.trim()) ? question.suggestion : text.trim().replace(/[。!！]$/,'').replace(/^(?:我想要|我说的是|用|选择|每行是|每行代表)/,'').replace(/^「(.+)」$/,'$1')
  const value=(question.kind==='each' ? per.exec(reply)?.[1] : undefined) ?? reply
  if (!value || value.length>160 || /[\r\n]/.test(value)) return plan
  if (question.kind==='each') step.each=value
  else if (question.field!==undefined && step.columns[question.field]) step.columns[question.field]=[value,step.columns[question.field][1]]
  return plan
}

/** 沿用已有 JSON 提取器的错误含义，不返回解析器原文或堆栈。 */
export function jsonMessage(problem:Problem,en?:boolean) {
  const labels = {
    invalidJson:['解析失败','Parsing failed'],
    fileError:['无法按 UTF-8 读取，请检查文件编码和格式。','Could not read UTF-8 text. Check the file format and encoding.'],
    precision:['浏览器无法精确保留长数字，请将编号写成字符串后重试。','This browser cannot preserve long numbers exactly. Quote identifiers as strings.'],
    noRecords:['没有可提取的记录，请核对原文。','No records found. Check your input.'],
    tooDeep:['JSON 嵌套层级过深，请先缩小范围。','The JSON is nested too deeply. Use a smaller section.']
  }
  return labels[problem][en?1:0]
}
