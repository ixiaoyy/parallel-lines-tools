import { parseValue, childPath, rawNumber, ExtractionError } from '../../pages/tools/json/extract-fields/service'
import { limits, MergeError, type Cell } from '../../pages/tools/office/excel-merge/table'
import { isFieldPath } from './jsonLayout'
import type { Records } from './records'
import type { RecordStep } from './recordStep'

export type JsonStep = Extract<RecordStep,{op:'json'}>
export type Relocation = { oldBase:string; newBase:string }
export type Clarification = {move?:Relocation; kind:'each'|'field'; names:string[]; field?:number; unmatched?:boolean}
export type Problem = 'invalidJson'|'fileError'|'precision'|'noRecords'|'tooDeep'
type Item = {path:string; parent?:Item; values:Map<string,Cell|null>}
type Group = {path:string; key:string; parent?:Group; items:Item[]; fields:Map<string,string>}
export type JsonSource={each:string;columns:[string,string][]}
type Result = {data:Records;source:JsonSource} | {ask:Clarification} | {issue:Problem}

/** 工作簿数值只有 15 位有效数字。超出或会变形的数保留原字面量；文本不执行公式。 */
function scalar(value:unknown): Cell|null {
  if (value === null) return null
  if (rawNumber(value)) {
    const literal = JSON.stringify(value)
    const number = Number(literal)
    const digits = literal.split(/[eE]/)[0].replace(/[-.]/g,'').replace(/^0+/,'')
    if (digits.length > 15 || !Number.isFinite(number) || Number.isInteger(number) && !Number.isSafeInteger(number) ||
        (number === 0 && /[1-9]/.test(digits)) || Object.is(number,-0)) return {value:literal}
    return {value:number}
  }
  return {value:value as string|number|boolean}
}

/** 一遍读取整份结构。每个数组成员只关联自己的祖先，兄弟数组永不相乘或按位置配对。 */
function inspect(root:unknown) {
  const groups = new Map<string,Group>()
  let rows = 0, cells = 0
  function group(path:string,key:string,parent?:Group) {
    let result = groups.get(path)
    if (!result) {
      result = {path,key,parent,items:[],fields:new Map()}
      groups.set(path,result)
    }
    return result
  }
  function item(bucket:Group,path:string,parent?:Item) {
    if (++rows > limits.cells) throw new MergeError('tooLarge')
    const node:Item = {path,parent,values:new Map()}
    bucket.items.push(node)
    return node
  }
  function visit(value:unknown, path:string, actual:string, key:string, bucket:Group, row:Item, depth:number) {
    if (depth > 64) throw new ExtractionError('tooDeep')
    if (Array.isArray(value)) {
      const nested = group(path+'[]',key,bucket)
      value.forEach((child,i) => {
        const at = actual+'['+i+']'
        visit(child,nested.path,at,key,nested,item(nested,at,row),depth+1)
      })
    } else if (value !== null && typeof value === 'object' && !rawNumber(value)) {
      for (const [name,child] of Object.entries(value)) {
        visit(child,childPath(path,name),childPath(actual,name),name,bucket,row,depth+1)
      }
    } else {
      if (++cells > limits.cells) throw new MergeError('tooLarge')
      bucket.fields.set(path,key)
      row.values.set(path,scalar(value))
    }
  }
  const top = group('$','$')
  visit(root,'$','$','value',top,item(top,'$'),0)
  return [...groups.values()]
}

/** 保留完整路径作为消歧依据。既支持标准路径，也允许只说唯一的字段名。 */
function short(path:string) {
  return path.replace(/^\$(?:\[\])?\.?/,'').replaceAll('[]','') || path
}
function resolve(names:Map<string,string>, name:string) {
  if (names.has(name)) return name
  const matches = [...names].filter(([path,key]) => short(path) === name || (!name.includes('.') && key === name))
  return matches.length === 1 ? matches[0][0] : undefined
}
function inherited(group:Group) {
  const fields = new Map<string,string>()
  const chain:Group[] = []
  for (let current:Group|undefined=group; current; current=current.parent) chain.unshift(current)
  for (const level of chain) for (const [path,key] of level.fields) fields.set(path,key)
  return fields
}

/** 对话中优先用原文短名称；不同层级重名时才展示带父级的名字。 */
function labels(fields: Map<string,string>) {
  const counts = new Map<string,number>()
  for (const name of fields.values()) counts.set(name,(counts.get(name) ?? 0)+1)
  return [...fields].map(([path,name]) => {
    if (path === '$[]') return '最外层'
    if (!name || name.includes('.')) return path
    return counts.get(name) === 1 ? name : short(path)
  })
}

/** 只有完整的一组路径一起移动、原列表和字段后缀全部保留时，才可一次向用户确认。
 * 不能用某一个恰好同名的末级字段，把两张不相干的子表拼接起来。
 */
function relocation(groups:Group[],step:JsonStep):Relocation|undefined {
  if (!step.each.endsWith('[]') || !isFieldPath(step.each) || !step.columns.length ||
      !step.columns.every(([path])=>isFieldPath(path))) return
  const before=step.each.split('.')
  if (before.length<2) return
  let proposal:Relocation|undefined
  for (const group of groups) {
    if (!group.path.endsWith('.'+before.at(-1))) continue
    const after=group.path.split('.')
    let same=1
    while (same<Math.min(before.length,after.length)-1 && before.at(-1-same)===after.at(-1-same)) same++
    const oldBase=before.slice(0,-same).join('.')
    const newBase=after.slice(0,-same).join('.')
    if (oldBase===newBase || !isFieldPath(group.path)) continue
    const fields=inherited(group)
    if (!step.columns.every(([path])=>{
      const moved=newBase+path.slice(oldBase.length)
      return path.startsWith(oldBase+'.') && isFieldPath(moved) && fields.has(moved)
    })) continue
    if (proposal) return
    proposal={oldBase,newBase}
  }
  return proposal
}

/** 未给行层级时，只有所有指定字段都能在同一条祖先链上确定才自动取行，禁止拼凑两组列表。 */
function select(groups:Group[], step:JsonStep): Group | Clarification {
  const choices = groups.length === 1 ? groups : groups.slice(1)
  const names = new Map(choices.map(group=>[group.path,group.key]))
  if (step.each) {
    const path = step.each === '最外层' && names.has('$[]') ? '$[]' : resolve(names,step.each)
    const found = choices.find(group=>group.path===path)
    if (found) return found
    const move=relocation(choices,step)
    if (move) return {kind:'each',names:labels(names),move}
  } else {
    if (choices.length === 1) return choices[0]
    if (step.columns.length) {
      const matches = choices.filter(group=>{
        const fields = inherited(group)
        return step.columns.every(([name])=>resolve(fields,name))
      })
      if (matches.length === 1) return matches[0]
      // 名称和文件里的写法完全不一样时，不要求用户先猜属于哪一层英文列表。
      if (!matches.length && step.columns.some(([name])=>!groups.some(item=>resolve(item.fields,name)))) {
        return {kind:'each',names:labels(names),unmatched:true}
      }
    }
  }
  return {kind:'each',names:labels(names),unmatched:!!step.each && ![...names.values()].includes(step.each)}
}

/** 生成结构和实际执行共用同一个解析器，不能用第一条样本推断整份结构。 */
async function readGroups(file:File):Promise<Group[]|{issue:Problem}> {
  if (file.size > limits.bytes) throw new MergeError('fileSize')
  let text:string
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()) }
  catch { return {issue:'fileError'} }
  let groups:Group[]
  try { groups = inspect(parseValue(text)) }
  catch (error) {
    if (error instanceof MergeError) throw error
    if (error instanceof SyntaxError) return {issue:'invalidJson'}
    if (error instanceof RangeError || error instanceof ExtractionError && error.code === 'tooDeep') return {issue:'tooDeep'}
    if (error instanceof ExtractionError && error.code === 'precision') return {issue:'precision'}
    throw error
  }
  return groups
}

/** 仅生成完整字段名集合。只在本机遍历数据，不序列化值、数组长度或原件。 */
export async function describeJson(file:File):Promise<{paths:string[]}|{issue:Problem}> {
  const groups=await readGroups(file)
  if (!Array.isArray(groups)) return groups
  const paths=new Set<string>()
  for (const group of groups) {
    if (group.path!=='$' && isFieldPath(group.path)) paths.add(group.path)
    for(const path of group.fields.keys()) if (isFieldPath(path)) paths.add(path)
  }
  return {paths:[...paths].sort()}
}

/** 只输出选定记录的标量，缺字段和 null 均留空，在来源列中分开标注。 */
export async function jsonRows(file:File, ref:string, step:JsonStep, complete=false): Promise<Result> {
  const groups=await readGroups(file)
  if (!Array.isArray(groups)) return groups
  const group = select(groups,step)
  if ('kind' in group) return {ask:group}
  const fields = inherited(group)
  if (!group.items.length || !fields.size) return {issue:'noRecords'}
  if (!step.columns.length && fields.size > limits.columns) throw new MergeError('tooLarge')
  // 省略列名时检查完整字段集合，不用第一行猜测后续记录。
  const columns = step.columns.length ? step.columns : [...fields].map(([path,key]) =>
    [path, key && resolve(fields,key) === path ? key : path])
  if (columns.length > limits.columns || group.items.length > limits.rows ||
      columns.length * group.items.length > limits.cells) throw new MergeError('tooLarge')
  const paths:string[] = []
  for (const [i,[name]] of columns.entries()) {
    const path = resolve(fields,name)
    if (!path || paths.includes(path)) return {ask:{kind:'field',field:i,names:labels(fields)}}
    paths.push(path)
  }
  const headers = columns.map(([,title])=>title)
  if (new Set(headers).size !== headers.length) headers.splice(0,headers.length,...paths)
  // 明确要原行时，先按原来的列映射选定列表，再补齐同一记录及祖先的标量。绝不展开兄弟列表。
  if (complete && step.columns.length) {
    if (fields.size>limits.columns || fields.size*group.items.length>limits.cells) throw new MergeError('tooLarge')
    for (const [path,key] of fields) {
      if (paths.includes(path)) continue
      let title=key && resolve(fields,key)===path && !headers.includes(key) ? key : path
      while (headers.includes(title)) title='_'+title
      paths.push(path)
      headers.push(title)
    }
  }
  let size = 0
  const entries = group.items.map((row,i)=>{
    const absent:string[]=[], empty:string[]=[]
    const cells = paths.map((path,j) => {
      let current:Item|undefined=row
      while (current && !current.values.has(path)) current=current.parent
      const cell = current?.values.get(path)
      if (cell === undefined) absent.push(headers[j])
      if (cell === null) empty.push(headers[j])
      if (typeof cell?.value === 'string') size += cell.value.length
      return cell ?? null
    })
    const source = '第 '+ref.slice(1)+' 份 · '+file.name+' · '+row.path
    const origin = [source, absent.length && '缺少：'+absent.join('、'), empty.length && 'null：'+empty.join('、')].filter(Boolean).join(' · ')
    size += origin.length
    if (size > limits.bytes) throw new MergeError('tooLarge')
    return {cells,origins:[origin],location:{file:source,line:i+1}}
  })
  // 保留实际命中的层级和路径，不能把用户的简称或第一行的字段猜测作为重做依据。
  return {data:{headers,entries},source:{each:group.path,columns:paths.map((path,i)=>[path,headers[i]])}}
}
