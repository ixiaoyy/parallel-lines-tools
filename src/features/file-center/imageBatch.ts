import {
  compressImages, IMAGE_LIMITS, ImageCompressionError, validateImageDimensions
} from '../../pages/tools/image/generic/compress/service'
import { readDeskCompressionPreset } from '../../pages/tools/image/generic/compress/deskPreset'
import { archive, resizeImages } from '../../pages/tools/image/generic/resize/service'
import { ResizeError } from '../../pages/tools/image/generic/resize/types'
import { resizeLabels } from '../../pages/tools/image/generic/resize/labels'
import { preset } from '../../pages/tools/image/generic/resize/dimensions'
import { imageSpec, type ImageStep } from './imageSpec'

type Photo = {file:File; width:number; height:number}
type Output = {photos:Photo[]; delivery?:File; text:string; details?:string[];over?:number} | {issue:string; failed?:number}

/** 在本机重读导出尺寸，不能把编码器设置值当作成品实际大小。 */
async function dimensions(file:File,signal:AbortSignal) {
  await validateImageDimensions(file)
  signal.throwIfAborted()
  const image=await createImageBitmap(file,{imageOrientation:'from-image'})
  try {
    signal.throwIfAborted()
    return {width:image.width,height:image.height}
  } finally {image.close()}
}

/** 一次处理整组同序图片。未达上限或任一原件失败时不交付残缺的包，也不继续合订。 */
export async function imageBatch(
  step:ImageStep, input:File[], terminal:boolean, resized:boolean, signal:AbortSignal, english?:boolean
):Promise<Output> {
  const spec=imageSpec(step.request)
  if (!spec || spec.op!==step.op || !input.length) throw new Error('invalid_file_action')
  const say=(zh:string,en:string)=>english?en:zh
  const details:string[]=[]
  const size=(value:number)=> value>=1000 ? (value/1000).toLocaleString('en-US',{maximumFractionDigits:3})+' KB' : value+' B'
  const photos:Photo[]=[]
  const auto='auto' in spec && spec.auto
  const over:number[]=[]
  let checking:number|undefined
  let singleDimensions=''
  let bundle:File|undefined
  try {
    if (spec.op==='resize' || spec.bytes===undefined) {
      // 只要求格式或质量时一次按指定上限绘制，不运行体积压缩循环、不擅自缩图。
      const params=spec.op==='resize' ? spec.details : {mode:'fit',up:'0',width:String(spec.edge),height:String(spec.edge)}
      const parsed=preset('#desk-resize-v1?'+new URLSearchParams(params))
      if (parsed.state!=='ready') throw new Error('invalid_file_action')
      const rows=await resizeImages(input,parsed.options,signal,()=>{},spec.op==='resize' ? undefined : {
        type:spec.format==='keep' ? undefined : `image/${spec.format}`,quality:spec.quality
      })
      for (const [index,row] of rows.entries()) {
        if ('issue' in row) return {issue:resizeLabels(say)[row.issue],failed:index}
        singleDimensions=row.after.join(' × ')+' px'
        photos.push({file:row.output,width:row.after[0],height:row.after[1]})
        details.push(row.output.name+' · '+row.after.join(' × ')+' px · '+size(row.output.size))
      }
      if (terminal && rows.length>1) bundle=new File([await archive(rows,signal)],'resized-images.zip',{type:'application/zip'})
    } else {
      // 前一步已确定尺寸时，不让旧页面默认的 1920 长边改变用户指定的结果。
      const locked=resized && !step.request.includes('长边')
      const edge=locked ? IMAGE_LIMITS.dimension : spec.edge
      const parsed=readDeskCompressionPreset('#desk-image-v1?'+new URLSearchParams({
        bytes:String(spec.bytes),edge:String(edge),format:spec.format
      }),IMAGE_LIMITS.dimension)
      if (parsed.kind!=='ready') throw new Error('invalid_file_action')
      // 显式指定质量时，即使无需跳过编码也必须先核对原件头和动画。
      if (spec.quality!==undefined) {
        for (const [index,file] of input.entries()) {
          signal.throwIfAborted()
          checking=index
          await validateImageDimensions(file)
        }
        checking=undefined
      }
      const compressed=await compressImages(input,{...parsed.values,quality:spec.quality ?? 80},{signal,archive:terminal,keepResolution:locked,keepIfFits:spec.quality===undefined,preferSmaller:auto})
      if (!compressed) throw new Error('invalid_file_action')
      for (const [index,file] of compressed.results.entries()) {
        checking=index
        const actual=await dimensions(file,signal)
        const before=locked ? await dimensions(input[index],signal) : null
        if (!auto && file.size>spec.bytes) over.push(index)
        if ((!terminal && over.length) || (!auto && Math.max(actual.width,actual.height)>edge) ||
            before && (before.width!==actual.width || before.height!==actual.height)) {
          return {failed:index,issue:say('这张图片未达到目标大小，可尝试减小尺寸或降低质量。','This image did not reach the target size. Try smaller dimensions or lower quality.')}
        }
        singleDimensions=actual.width+' × '+actual.height+' px'
        details.push(file.name+' · '+actual.width+' × '+actual.height+' px · '+size(file.size))
        photos.push({file,...actual})
      }
      bundle=compressed.zipFile ?? undefined
    }
    signal.throwIfAborted()
    if (photos.length!==input.length) throw new Error('invalid_file_action')
    const single=photos.length===1
    const summary=single ? singleDimensions : say(photos.length+' 张图片已打包。',photos.length+' images in one ZIP.')
    let text=spec.op==='compress' && spec.bytes!==undefined && !auto && !single && !over.length
      ? say(photos.length+' 张图片均不超过 '+size(spec.bytes)+'。',photos.length+' images, each ≤ '+size(spec.bytes)+'.') : summary
    if (spec.op==='compress' && spec.bytes!==undefined && terminal) {
      const total=input.reduce((n,file)=>n+file.size,0)
      const bytes=photos.reduce((n,photo)=>n+photo.file.size,0)
      const saved=Math.floor(100*(1-bytes/total))
      if (over.length) text=say(photos.length+' 张中有 '+over.length+' 张超过 '+size(spec.bytes)+'。',over.length+' of '+photos.length+' images exceed '+size(spec.bytes)+'.')
      if (saved>0) text+=' '+say('体积减小 '+saved+'%。','Size reduced by '+saved+'%.')
      else if (bytes>=total) text+=' '+say('文件没有变小。','No size reduction.')
      details.unshift(size(total)+' → '+size(bytes))
      if (photos.some((photo,i)=>photo.file.type==='image/jpeg' && input[i].type==='image/jpeg'))
        text+=' '+say('JPEG 可能保留拍摄位置等 EXIF 信息。','JPEG may retain EXIF information including location.')
    }
    const delivery=!terminal ? undefined : single ? photos[0].file :
      bundle && new File([bundle],say('图片 · '+photos.length+' 张.zip',bundle.name),{type:'application/zip'})
    return {photos,text,details:details.length>1 ? details : undefined,delivery,over:over[0]}
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof ResizeError) return {issue:resizeLabels(say)[error.issue]}
    if (error instanceof ImageCompressionError) {
      const failed=error.index ?? checking
      if (error.code==='animation') return {failed,issue:say('暂不支持动画 PNG/WebP，避免压缩后丢失动画帧。','Animated PNG/WebP is not supported because compression would lose frames.')}
      if (error.code==='invalidImage') return {failed,issue:say('无法读取图片文件头，文件可能损坏或使用了不支持的编码。','Could not read an image header. The file may be damaged or use an unsupported encoding.')}
      return {failed,issue:say('压缩失败，未保存本批结果。请减少文件数量或换用其他支持的格式。','Compression failed. Try fewer images or another supported format.')}
    }
    if (checking!==undefined && error instanceof DOMException && error.name==='InvalidStateError')
      return {failed:checking,issue:resizeLabels(say).invalid}
    throw error
  }
}
