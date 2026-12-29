import {expect,it} from 'vitest'
import {batchLimit,directorySource,folderText,sourceName,verifySources,type Row} from './folderSource'
import {localFilter,matchRows,privateQuery,readFilter,splitGoal} from './folderFilter'
import {readTaskWithSources} from './deskTask'

const now=Date.now()
const rows:Row[]=['华东/报表.csv','华西/报表.csv','华东/报表备份.csv','华东/名单.xlsx','华东/资料.log'].map((path,id)=>({
  id,path,time:now-(10-id*2)*86400000,size:(id+1)*1000000
}))
const chosen=(query:string)=>matchRows(rows,localFilter(query),now).yes.map(item=>item.id)

it('筛选全量后按修改时间和大小排序，重名不去重，时间边界包含当天',()=>{
  expect(chosen('最新的两份 Excel，排除备份')).toEqual([3,1])
  expect(chosen('只处理华东目录下的 Excel，名称包含报表，排除备份')).toEqual([0])
  expect(chosen('最近一周修改的表格，按文件名称升序')).toEqual([2,3])
  expect(chosen('超过 2 MB 的 CSV')).toEqual([2])
  expect(chosen('只处理包含报表的文件，排除备份')).toEqual([0,1])
  expect(chosen('最近一个月修改过的 Excel，排除备份，修改时间倒序')).toEqual([3,1,0])
  expect(chosen('')).toEqual([0,1,2,3])
  expect(chosen('最近八天修改的表格，修改时间倒序')).toEqual([3,2,1])
  expect(chosen('最新的 1 份 TXT')).toEqual([])
  expect(localFilter('今年第四季度的报表')).not.toHaveProperty('days')
  expect(splitGoal('找出所有 TXT，排除备份，转成 PDF')).toEqual({query:'找出所有 TXT，排除备份',goal:'转成 PDF'})
  expect(splitGoal('把目录里的 Excel 合并，排除临时文件，按城市统计').goal).toBe('合并，按城市统计')
  expect(splitGoal('转成 PDF')).toEqual({query:'',goal:'转成 PDF'})
})

it('确认只传编号，模型没有路径访问权限；拒绝脚本、异常数量和隐式规则',()=>{
  const local=privateQuery('在华东目录筛选，排除报表.csv',rows,'样本')
  expect(local.text).not.toMatch(/华东|报表/)
  expect(local.decode({exclude:['【本机1】'],directory:'【本机2】'})).toEqual({exclude:['报表.csv'],directory:'华东'})
  expect(privateQuery('打开 D:\\私人\\清单.txt',rows,'样本').text).not.toContain('私人')
  for (const r of [{sort:'run'}, {limit:-1}, {limit:1.2}, {days:0}, {include:['']}, {types:['exe']}, {script:'echo'}, {maxMB:1,minMB:2}])
    expect(()=>readFilter(r)).toThrow()
  expect(()=>local.decode({include:['【本机7】']})).toThrow()
  expect(batchLimit(Array.from({length:21},()=>({name:'a.pdf',size:1})),'合并')).toBe('20')
  expect(batchLimit([{name:'a.xlsx',size:20*1024*1024},{name:'b.csv',size:1}],'合并')).toBe('20 MiB')
})

it('1000 条后从迭代器继续，保留部分失败和子目录，旧编号失效；文档改动与失权不会读旧件',async()=>{
  let stale=false,denied=false
  const handle=(name:string)=>({kind:'file',name,async getFile(){
    if (denied || name==='坏件.txt') throw new DOMException('denied','NotAllowedError')
    return new File([stale?'new':'v'],name,{lastModified:now})
  }})
  const dir={name:'目录',async *values(){
    for(let i=0;i<1001;i++) yield handle(i+'.txt')
    yield handle('坏件.txt')
    yield {kind:'directory',name:'子目录',async *values(){yield handle('0.txt')}}
  }}
  const reader=directorySource(dir as unknown as Parameters<typeof directorySource>[0])
  const top=await reader.next(false)
  expect(top.rows).toHaveLength(100)
  const all:Row[]=[]
  for(let n=0;n<11;n++) {
    const chunk=await reader.next(n?undefined:true)
    all.push(...chunk.rows)
    expect(chunk.done).toBe(n===10)
  }
  expect(all.length).toBe(1003)
  expect(all[1000].path).toBe('1000.txt')
  expect(all[1001].failed).toBe(true)
  const select=(ids:number[])=>reader.select({ids,rule:'',goal:''})
  await expect(select([top.rows[0].id])).rejects.toThrow()
  const ids=[all[1002].id,all[0].id]
  const {files}=await select(ids)
  expect(files.map(sourceName)).toEqual(['目录/子目录/0.txt','目录/0.txt'])
  expect(folderText('核对 0.txt 的 1/2',files)).toBe('核对 同名附件 的 1/2')
  stale=true
  await expect(select(ids)).rejects.toThrow()
  expect((await verifySources(files))?.reason).toBe('changed')
  denied=true
  expect((await verifySources(files))?.reason).toBe('denied')
  reader.close()
  await expect(reader.next()).rejects.toThrow()
})
it('目录来源与原件配对；没有来源的旧包不变，拒绝错名及夹带额外权限',()=>{
  const file=new File(['doc'],'A.txt',{type:'text/plain'})
  const last=new File(['PDF'],'result.pdf',{type:'application/pdf'})
  const task={files:[file],chain:[{version:1,last,summary:'完成',messages:['用户：转成 PDF'],
    plan:{steps:[{op:'pdf',from:['f1']}]},recipe:undefined,pages:1,photos:undefined}]}
  expect(readTaskWithSources(task).files).toEqual([file])
  for(const sources of [[],['样本/B.txt'],['../A.txt'],[{}]]) expect(()=>readTaskWithSources({...task,sources})).toThrow()
  expect(()=>readTaskWithSources({...task,sources:['样本/A.txt'],handle:{}})).toThrow()
  expect(readTaskWithSources({...task,sources:['样本/A.txt']}).files.map(sourceName)).toEqual(['样本/A.txt'])
})
