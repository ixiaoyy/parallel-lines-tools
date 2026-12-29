import { afterEach, expect, it, vi } from 'vitest'
import { executeTask } from './execute'
import { compressImages } from '../../pages/tools/image/generic/compress/service'
import { imageSpec } from './imageSpec'

vi.mock('../../pages/tools/image/generic/compress/service',async original=>({
  ...await original<typeof import('../../pages/tools/image/generic/compress/service')>(),
  compressImages:vi.fn(),
  validateImageDimensions:vi.fn()
}))
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks()})

it('超出单张限制一字节不作成功交付，直到本人明确索取实际大小的完整压缩包',async()=>{
  const files=[new File(['a'],'甲.jpg',{type:'image/jpeg'}),new File(['b'],'乙.jpg',{type:'image/jpeg'})]
  vi.stubGlobal('createImageBitmap',async()=>({width:300,height:100,close(){}}))
  const results=files.map((file,i)=>new File([new Uint8Array(200000+i)],file.name,{type:file.type}))
  const zipFile=new File(['zip'],'压缩包.zip',{type:'application/zip'})
  vi.mocked(compressImages).mockResolvedValue({results,zipFile})
  const signal=new AbortController().signal
  if (!signal.throwIfAborted) Object.assign(signal,{throwIfAborted(){if (signal.aborted) throw signal.reason}})
  const task={files,text:'图片压到每张200000字节，长边不超过1600像素，转成JPEG',messages:[]}
  const first=await executeTask(task,signal)
  expect(first.file).toBeUndefined()
  expect(first.pending?.offer?.photos).toHaveLength(2)
  expect(first.pending?.imageFailure?.slot).toBe(1)
  expect(vi.mocked(compressImages).mock.calls[0][1].maxFileSizeInMB*1048576).toBe(200000)
  const pending=first.pending
  const cancelled=await executeTask({...task,pending,text:'取消'},signal)
  expect(cancelled.file).toBeUndefined()
  const accepted=await executeTask({...task,pending,text:'按实际大小导出'},signal)
  expect(accepted.text).toContain('1 张超过')
  expect(accepted.file?.type).toBe('application/zip')
  expect(accepted.photos?.map(p=>p.file.size)).toEqual([200000,200001])
  expect(compressImages).toHaveBeenCalledTimes(1)
})

it('默认压缩不覆盖明确目标或其他要求',()=>{
  expect(imageSpec('帮我压缩一下这些照片')).toMatchObject({auto:true,bytes:1048576,format:'keep',edge:1920,quality:80})
  expect(imageSpec('照片压到每张 .2 MB')).toMatchObject({bytes:200000})
  for(const text of ['不要压缩图片','怎么压缩图片','压缩图片并发送','把照片压到每张 .1.2 MB']) expect(imageSpec(text)).toBeUndefined()
})
