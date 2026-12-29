import type { Row } from './folderSource'
import { formatOf } from './intent'

// 条件只描述文件元数据，不接受脚本、绝对路径访问、文件正文或工作表操作。
export type Filter = {
  types?:string[]; include?:string[]; exclude?:string[]; directory?:string
  days?:number; minMB?:number; maxMB?:number; limit?:number
  sort?:'name'|'nameDesc'|'recent'|'oldest'|'largest'|'smallest'
}
const kinds:Record<string,string[]>={excel:['xlsx','csv'],表格:['xlsx','csv'],word:['docx'],图片:['jpg','jpeg','png','webp'],image:['jpg','jpeg','png','webp']}
const words=/xlsx|csv|json|pdf|docx|txt|jpeg|jpg|png|webp|excel|表格|word|图片|images?/gi
const invalid=()=>new Error('invalid_filter')

/** 模型和换批只允许有界、可解释的筛选条件；重建对象避免执行多余属性。 */
export function readFilter(value:unknown):Filter {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw invalid()
  const rule:Filter={}
  const term=(s:unknown):s is string=>typeof s==='string' && !!s.trim() && s.length<=255 && !/[\x00-\x1f]/.test(s)
  for (const [key,v] of Object.entries(value)) {
    if (key==='include'||key==='exclude'||key==='types') {
      if (!Array.isArray(v)||!v.length||v.length>40||!v.every(term)) throw invalid()
      if (key==='types' && !v.every(item=>/^(xlsx|csv|json|pdf|docx|txt|jpeg|jpg|png|webp)$/.test(item))) throw invalid()
      rule[key]=v
    } else if (key==='directory' && term(v)) rule.directory=v
    else if (key==='sort' && typeof v==='string' && ['name','nameDesc','recent','oldest','largest','smallest'].includes(v)) rule.sort=v as Filter['sort']
    else if ((key==='days'||key==='limit') && Number.isSafeInteger(v) && v>0) rule[key]=v
    else if ((key==='minMB'||key==='maxMB') && Number.isFinite(v) && v>=0) rule[key]=v
    else throw invalid()
  }
  if (rule.minMB!==undefined && rule.maxMB!==undefined && rule.minMB>=rule.maxMB) throw invalid()
  return rule
}

/** 只拆明确的选件要求，保留后续业务条件。无法按元数据确定的业务日期不冒充修改日期。 */
export function splitGoal(text:string) {
  const input=text.trim()
  const cut=input.match(/^(.+?)[，,；;]\s*((?:再|然后|并)?(?:把|将|合并|转|压缩|生成|导出|按(?:照)?(?:城市|表头)|统计|核对|提取第|做成|整理成|convert|merge|compress).*)$/i)
  const prefix=cut?.[1]??input
  const useful=/文件夹|目录|最近|最新|最大|最小|超过|大于|小于|修改过|文件名|名称|后缀|包含|找出|找到|筛选出|只选|排除.*(?:文件|备份)|按文件|folder|latest|modified/i.test(prefix)
  if (!useful) return {query:'',goal:input}
  const rest=cut?.[2].replace(/^(?:再|然后|并)/,'')??''
  // 「把目录里所有月报合并，排除临时文件，按城市统计」不能把首个合并步骤吞到筛选里。
  const merge=prefix.match(/^(.+?)(按表头合并|合并)([，,](?:排除|去掉|跳过|不要).*)?$/)
  if (merge && !/不要合并|不合并|不需要合并/.test(prefix))
    return {query:merge[1]+(merge[3]??''),goal:[merge[2],rest].filter(Boolean).join('，')}
  if (cut) return {query:prefix,goal:rest}
  const tail=prefix.match(/^(.+?)(合并(?:为|成)?(?:一份)?(?:PDF|Excel)?|转[为成]?(?:一份)?PDF|压缩到.+)$/i)
  if (tail && !/不|别/.test(tail[1].slice(-3))) return {query:tail[1],goal:tail[2]}
  return {query:prefix,goal:/合并|转成|统计|汇总|导出|核对|压缩|生成/.test(input)?input:''}
}

const digits:Record<string,number>={一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}
function number(s:string) {return digits[s]??Number(s)}

/** 本地解释常用、可组合的条件。实际条件始终先展示给用户，不自动提交。 */
export function localFilter(text:string):Filter {
  const s=text.normalize('NFKC').trim()
  const r:Filter={}
  const match=s.replace(/(?:转成|导出|生成|做成|转为).*$/,'').replace(/(?:排除|不要|去掉|跳过|不含|exclude)[^,;]*/gi,'').match(words)
  if (match) r.types=[...new Set(match.flatMap(t=>kinds[t.toLowerCase().replace(/^images$/,'image')]??[t.toLowerCase()]))]
  const dir=s.match(/(?:只处理|只选|来自|位于|在)?[「\u201c"']?([^，,、；;「\u201c"'\s]+?)[」\u201d"']?(?:子目录|目录下|文件夹下|文件夹里)/)
  const subdir=dir?.[1].replace(/^(请|把|将|只处理|只选|在)+/,'')
  if (subdir && !/^(这|该|当前|选中|这个|当前的|我的|本地)$/.test(subdir)) r.directory=subdir
  const term=(v:string)=>v.trim().replace(/^[「\u201c"']|[」\u201d"']$/g,'').replace(/(?:的)?(?:文件|表格|报表文件|图片)$/,'')
  const include=s.match(/(?:(?:名称|文件名|名字|名中|名里)(?:中|里)?(?:包含|含有|含|带有|带|是)|(?:^|只处理|筛选|所有|找出)包含)\s*(.+?)(?:的(?:文件|表格|图片|Excel|PDF)|[,，;；]|$)/i)
  if (include) r.include=[term(include[1])].filter(Boolean)
  const exclude=s.match(/(?:排除|不要|去掉|跳过|不含|exclude)\s*([^，,；;]+)/i)
  if (exclude) {
    const list=exclude[1].replace(/^(?:文件名|名称)?(?:含有|包含|含)?/,'').split(/、|以及|和|或/).map(term).filter(Boolean)
    if (list.includes('临时')) list.push('~$','.tmp')
    if (list.length) r.exclude=list
  }
  const age=s.match(/(?:最近|过去|近|last)\s*([一两二三四五六七八九十]|\d+)\s*(天|日|周|个月|days?)/i)
  if (age && /修改|更新|modified/i.test(s)) r.days=number(age[1])*({周:7,个月:30}[age[2]]??1)
  for (const m of s.matchAll(/(超过|大于|小于|低于|>|<)\s*(\d+(?:\.\d+)?)\s*([kmgt]?)b/gi)) {
    const mb=Number(m[2])*1000**('bkmgt'.indexOf(m[3].toLowerCase()||'b')-2)
    r[/小于|低于|</.test(m[1])?'maxMB':'minMB']=mb
  }
  if (/最新|最近修改|修改时间倒序|latest/i.test(s)) r.sort='recent'
  else if (/最早|修改时间升序/.test(s)) r.sort='oldest'
  else if (/最大|从大到小/.test(s)) r.sort='largest'
  else if (/最小|从小到大/.test(s)) r.sort='smallest'
  else if (/按(?:文件)?名/.test(s)) r.sort=/倒序|降序/.test(s)?'nameDesc':'name'
  const top=s.match(/(?:最新|最早|最大|最小|前|latest)\s*(?:的)?\s*([一两二三四五六七八九十]|\d+)/i)
  if (top && number(top[1])>0) r.limit=number(top[1])
  if (!r.include?.length) delete r.include
  if (s && !Object.keys(r).length && !/文件夹|目录|全部|所有|季度|月份/.test(s)) r.include=[s]
  return r
}

/** 只把用户键入的要求放进确认窗口；本机文件名、目录名和显式路径先替换，映射不离开当前调用。 */
export function privateQuery(input:string,rows:Row[],root:string) {
  if (!input) return {text:'',decode:readFilter}
  const tokens:string[]=[]
  const mask=(s:string)=>{tokens.push(s);return '【本机'+tokens.length+'】'}
  let text=input.replace(/(?:[a-z]:[\\/]|\\\\|(?<![\da-z:])\/(?=[^\d\s]))[^\s，,、；;。"\n]+/gi,mask)
  const names=new Set([root])
  for (const row of rows) for (const part of row.path.split('/')) if (part) names.add(part)
  for (const name of [...names].sort((a,b)=>b.length-a.length)) {
    if (!name||name.length>text.length||!text.toLowerCase().includes(name.toLowerCase())) continue
    text=text.replace(new RegExp(name.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'),'gi'),mask)
  }
  text=text.replace(/[^\s，,、；;。/\\]+?\.(?:xlsx|pdf|docx|csv|json|png|jpe?g|webp|txt)\b/gi,mask)
  const restore=(s:string)=>s.replace(/【本机(\d+)】/g,(_,id)=>{
    if (!tokens[Number(id)-1]) throw invalid()
    return tokens[Number(id)-1]
  })
  return {text,decode(value:unknown) {
    const rule=readFilter(value)
    if (rule.directory) rule.directory=restore(rule.directory)
    if (rule.include) rule.include=rule.include.map(restore)
    if (rule.exclude) rule.exclude=rule.exclude.map(restore)
    if (!Object.keys(rule).length) throw invalid()
    return readFilter(rule)
  }}
}

const sortLabels={name:'名称升序',nameDesc:'名称降序',recent:'最近修改优先',oldest:'最早修改优先',largest:'大文件优先',smallest:'小文件优先'}
/** 展示实际采用的条件，尤其是相对时间与取前几份的先后关系。 */
export function summary(r:Filter,en:boolean) {
  return [r.types?.join(' / '),r.directory && (en?'Folder: ':'目录：')+r.directory,
    r.include?.length && (en?'Name contains: ':'名称包含：')+r.include.join(' + '),
    r.exclude?.length && (en?'Exclude: ':'排除：')+r.exclude.join(' / '),
    r.days && (en?'Modified within '+r.days+' days':'近 '+r.days+' 天修改'),
    r.minMB!==undefined && '> '+r.minMB+' MB',r.maxMB!==undefined && '< '+r.maxMB+' MB',
    en?r.sort||'Name':sortLabels[r.sort??'name'],r.limit && (en?'First '+r.limit:'前 '+r.limit+' 份')].filter(Boolean).join(' · ')
}

/** 先过滤全部已扫描项，再排序截取。排除原因与确认清单使用同一次计算。 */
export function matchRows(rows:Row[],rule:Filter,now:number,en=false) {
  const yes:Row[]=[],no:{row:Row;reason:string}[]=[]
  const lower=(s:string)=>s.normalize('NFKC').toLowerCase()
  for (const row of rows) {
    const path=lower(row.path), name=path.slice(path.lastIndexOf('/')+1)
    const type=formatOf({name} as File)
    const reason=row.failed?(en?'Unreadable':'无法读取'):type==='other'?(en?'Unsupported':'不支持的格式'):
      rule.types && !rule.types.includes(type)?(en?'Type':'文件类型'):
      rule.directory && !path.slice(0,path.lastIndexOf('/')+1).split('/').includes(lower(rule.directory))?(en?'Folder':'所属目录'):
      rule.exclude?.some(t=>name.includes(lower(t)))?(en?'Excluded':'已排除'):
      rule.include?.some(t=>!name.includes(lower(t)))?(en?'Name':'名称不符'):
      rule.days && (row.time<now-rule.days*86400000||row.time>now)?(en?'Modified':'修改时间'):
      rule.minMB!==undefined && row.size<=rule.minMB*1e6 || rule.maxMB!==undefined && row.size>=rule.maxMB*1e6?(en?'Size':'大小不符'):''
    if (reason) no.push({row,reason})
    else yes.push(row)
  }
  const cmp=new Intl.Collator('zh-CN',{numeric:true})
  yes.sort((a,b)=>{
    const order=rule.sort
    const diff=order==='recent'?b.time-a.time:order==='oldest'?a.time-b.time:order==='largest'?b.size-a.size:order==='smallest'?a.size-b.size:0
    return diff || (order==='nameDesc'?-1:1)*cmp.compare(a.path.split('/').pop()!,b.path.split('/').pop()!) || cmp.compare(a.path,b.path)
  })
  if (rule.limit) for (const row of yes.splice(rule.limit)) no.push({row,reason:en?'Outside limit':'超出选取数量'})
  return {yes,no}
}
