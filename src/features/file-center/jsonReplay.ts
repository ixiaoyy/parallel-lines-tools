import type { JsonRecipe } from '../../pages/tools/office/excel-merge/workflowRecipe'
import { executeTask, type Result } from './execute'
import { readSnapshot } from './readSnapshot'
import { previewValue } from '../../pages/tools/office/excel-merge/service'

/** 只用本次的一份新原件，还原固定列和记录路径。执行与普通对话共用本机引擎，不触发结构授权或重规划。 */
export async function previewJsonRecipe(recipe:JsonRecipe,files:File[],signal:AbortSignal,english:boolean) {
  if (files.length!==1 || !/\.json$/i.test(files[0].name)) return
  const result=await executeTask({files,text:'同样处理',messages:[],english,previous:{steps:[
    {op:'json',from:['f1'],each:recipe.each,columns:recipe.columns},
    {op:'export',from:['s1'],as:recipe.as},
  ]}},signal)
  // 同名字段移层、缺列或歧义均需停止，不能按最后一级的名字偷偷换数据来源。
  if (!result.file && !result.pending && result.text) return {issue:result.text}
  if (!result.file || result.pending || !result.recipe || JSON.stringify(result.recipe)!==JSON.stringify(recipe)) return
  const details:string[]=[]
  if (recipe.as==='xlsx') {
    const [table]=await readSnapshot(result.file,signal)
    if (!table || table.name!=='结果') return
    const {headers,rows}=table.sheet
    for(const row of rows.slice(0,3)) {
      details.push(headers.map((name,i)=>name+'：'+previewValue(row[i]).slice(0,120)).join('，'))
    }
  } else {
    const text=await result.file.slice(0,4096).text()
    details.push(...text.split('\n\n').slice(0,3).map(line=>line.slice(0,400)))
  }
  signal.throwIfAborted()
  const preview:Result={text:result.text+(english?' Preview up to 3 rows. Reply export to continue.':' 最多预览 3 条，核对后回复「确认导出」。'),details}
  return {result,preview}
}
