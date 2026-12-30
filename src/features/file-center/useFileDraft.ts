import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { readPreset } from '../../pages/tools/office/excel-merge/review'
import { readDeskCompressionPreset, BYTES_PER_MIB } from '../../pages/tools/image/generic/compress/deskPreset'
import { deskPages } from '../../pages/tools/pdf/split-pdf/selection'
import { translationGoal, translationTarget } from './translationIntent'

/** 只在进入中心时读取深链。旧参数只预填匹配材料，编辑、换类型、发送或清空后不再覆盖本人要求。 */
export function useFileDraft(uploads:File[],replay:boolean,english:boolean) {
  const {state:entry,hash,search}=useLocation()
  const inCenter=new URLSearchParams(search).get('view')==='files'
  const [preset]=useState(()=>{
    const tag=inCenter && !replay ? hash : ''
    return {
      tag,sheet:readPreset(tag),image:readDeskCompressionPreset(tag,16384),
      compress:inCenter && entry?.compress===true, sheets:inCenter && entry?.sheets===true,
      documents:inCenter && entry?.documents===true,
      compare:inCenter && entry?.compare===true,merge:inCenter && entry?.merge===true,
      pages:inCenter ? (entry?.pages!==undefined ? entry.pages : deskPages(tag)) : ''
    }
  })
  const [active,activate]=useState(true)
  const [typed,write]=useState(()=>{
    if (preset.tag==='#desk-translation-v1' || translationTarget(preset.tag))
      return translationGoal(translationTarget(preset.tag) || (english?'zh':'en'),english)
    if (preset.tag==='#desk-monthly-v1') return english?'Monthly report':'生成月报'
    if (preset.documents) return english?'Compare documents':'比对文档'
    if (preset.compare || preset.tag==='#desk-check-v1') return english?'Compare two tables':'核对这两份表格'
    if (preset.merge || preset.tag==='#desk-merge-v1') return english?'Merge PDFs':'合并这些 PDF'
    const pages=preset.pages
    return typeof pages==='string' && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(pages)
      ? english?'Extract pages '+pages:'只保留第'+pages+'页' : ''
  })
  const [badPreset,setBadPreset]=useState(preset.pages===null)
  const {image,sheet}=preset
  const images=preset.compress || image.kind!=='none'
  const match=(file:File)=>images ? /\.(?:png|jpe?g|webp)$/i.test(file.name) : /\.(?:xlsx|csv)$/i.test(file.name)
  let draft=typed
  const related=active && !typed && !replay && uploads.length>0 && uploads.every(match)
  if (related && sheet.desk && sheet.key!==null) draft=['按表头合并',sheet.trim && '去掉文本首尾空格',
    sheet.key && '按'+sheet.key+'去重'].filter(Boolean).join('，')
  if (related && preset.compress) draft=english?'Compress images':'压缩图片'
  if (related && image.kind==='ready') {
    const {maxFileSizeInMB,maxWidthOrHeight,format}=image.values
    const bytes=maxFileSizeInMB*BYTES_PER_MIB
    const mime=format==='keep' ? '' : format?.slice(6).toUpperCase()
    draft='图片压到每张'+bytes+'字节，长边不超过'+maxWidthOrHeight+'像素'+(mime?'，转成'+mime:'，保留原格式')
  }
  const setDraft=(text:string)=>{activate(false);write(text)}
  const checkType=(additions:File[])=>{if(!additions.every(match)) activate(false)}
  return {draft,setDraft,checkType,inCenter,badPreset,setBadPreset,
    invalidImage:related && image.kind==='invalid',suggested:active && (sheet.desk || images),
    focus:preset.sheets || sheet.desk || images}
}
