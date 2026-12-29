import { omitImage } from './repairPlan'
import { imageRepair } from './imageRepair'
import { jpegReply } from './jpegConsent'
import { imageSpec } from './imageSpec'
import { describe, expect, it } from 'vitest';
import { executeTask, validatePlan } from './execute';
import { continuesPdf, localPlan, simplePdf } from './intent';

describe('文件中心与工作台共用的处理约定', () => {
  it('先合并再选页，兼容页码前置和旧的数字简写，不把附加要求截成一步', () => {
    expect(localPlan('把这两份 PDF 合并，然后只保留第 2 页',['pdf','pdf'],null)?.steps).toEqual([
      {op:'merge',from:['f1','f2']}, {op:'extract',from:['s1'],pages:'2'}
    ]);
    for (const command of ['请把第 2、4–6 页从 PDF 里拆出来','提取 PDF 2,4-6','从 PDF 中提取第 2 页及第 4 到 6 页']) {
      expect(localPlan(command,['pdf'],null)?.steps).toEqual([{op:'extract',from:['f1'],pages:'2,4-6'}]);
    }
    expect(localPlan('帮我合并 2 个 PDF',['pdf','pdf'],null)?.steps).toEqual([{op:'merge',from:['f1','f2']}]);
    expect(localPlan('合并成两份 PDF',['pdf','pdf'],null)).toBeUndefined();
    expect(localPlan('合并成一份 PDF',['pdf','pdf'],null)?.steps[0].op).toBe('merge');
    expect(localPlan('把这两份 PDF 合并，再',['pdf','pdf'],null)).toBeUndefined();
    expect(localPlan('请从PDF提取第1页，然后找出包含延期的段落整理成表格',['pdf'],null)).toBeUndefined();
  });

  it('页码缺少分隔符时，不执行、不猜测、不发起模型确认', async () => {
    const file = new File(['not a PDF'],'input.pdf');
    for (const text of ['只保留第1 3页','提取 PDF １　３','从 PDF 提取第 1 页第 3 页','把两份PDF合并，再取第1 3页']) {
      expect(localPlan(text,['pdf'],'pdf')).toBeUndefined();
      const result = await executeTask({files:[file],text,messages:[text],last:file},new AbortController().signal);
      expect(result).toEqual({text:'请用逗号分隔页码，例如「提取 PDF 第 1、3-5 页」。'});
    }
  });

  it('复合核对保留完整对话，不能把剩余条件拆成列名或退回单步追问', async () => {
    const files = [new File(['a'],'a.csv'),new File(['b'],'b.xlsx')];
    // 明确的范围现在可在本地完整执行，不能再丢掉末段，也不能把它当作数量以外的列。
    expect(localPlan('按编号核对数量，再只保留差异',['csv','xlsx'],null)?.steps).toEqual([
      {op:'check',from:['f1','f2'],rules:{keys:[['编号','编号']],values:[['数量','数量']],trimKeys:false,literal:false},take:'再只保留差异'},
      {op:'export',from:['s1'],as:'xlsx'}
    ])
    for (const text of ['按编号核对数量，再只保留差异并按日期排序','两表核对后只保留差异','按编号核对数量并导出结果','按编号核对金额，标出不一致的部分']) {
      const messages = ['用户：' + text];
      const result = await executeTask({files,text,messages},new AbortController().signal);
      expect(result.review).toEqual({messages,formats:['csv','xlsx'],last:null});
    }
    expect(localPlan('按编号核对「合并金额」',['csv','xlsx'],null)?.steps[0]).toMatchObject({
      rules:{values:[['合并金额','合并金额']]}
    });
  });

  it('按附件顺序混排现有 PDF 与转换件，并对合成结果选页', () => {
    const types = ['docx', 'pdf', 'png', 'txt', 'pdf'];
    const plan = localPlan('把这些文件合成一份PDF，再取第2、4页', types, null);
    expect(validatePlan(plan, types, null).steps).toEqual([
      { op: 'pdf', from: ['f1', 'f2', 'f3', 'f4', 'f5'] },
      { op: 'extract', from: ['s1'], pages: '2,4' }
    ]);
    const mix = { steps: [{ op:'pdf', from:['f2','f1'] }] };
    expect(validatePlan(mix, ['png','pdf'], null)).toEqual(mix);
    for (const formats of [['xlsx','pdf'], ['other','pdf'], ['pdf','pdf']]) {
      expect(() => validatePlan(mix, formats, null)).toThrow('invalid_file_action');
    }
  });

  it('新附件只有明确补件才带上旧成品，含额外条件时不擅自裁掉条件', () => {
    expect(localPlan('把这张图片追加到上一版末尾', ['png'], 'pdf')?.steps)
      .toEqual([{op:'pdf',from:['last','f1']}]);
    expect(localPlan('把附件放在刚才的 PDF 前面', ['pdf','pdf'], 'pdf')?.steps)
      .toEqual([{op:'merge',from:['f1','f2','last']}]);
    expect(localPlan('追加到末尾', ['docx'], 'pdf')?.steps[0].from).toEqual(['last','f1']);
    for (const text of ['不要追加到上一版','如何追加到上一版','把图片追加到这份PDF','这批也一样','合并成一份PDF']) {
      expect(continuesPdf(text)).toBe(false);
    }
    expect(localPlan('把图片追加到上一版末尾并加水印',['png'],'pdf')).toBeUndefined();
    expect(localPlan('把图片追加到上一版末尾',['png'],null)).toBeUndefined();
  });

  it('补件规划遗漏新附件或上一版时不交付半份结果', async () => {
    const files = [new File(['1'],'a.txt'), new File(['2'],'b.png')];
    const last = new File(['3'],'old.pdf');
    for (const from of [['last','f1'],['f1','f2']]) {
      await expect(executeTask({files, last, text:'把附件追加到上一版', messages:[],
        decision:{steps:[{op:'pdf',from}]}
      }, new AbortController().signal)).rejects.toThrow('invalid_file_action');
    }
  });

  it('组合转换、抽取及对上次结果的追问，不吞掉其他要求', () => {
    expect(simplePdf('把文件转pdf')).toBe(true);
    for (const text of ['如何把文件转pdf', '不要转 PDF', '把文件转 PDF 并翻译', '转成两个 PDF']) {
      expect(simplePdf(text)).toBe(false);
    }
    expect(localPlan('把这几张图片转成PDF，然后只留第2页',['png','jpg'],null)?.steps).toEqual([
      {op:'pdf',from:['f1','f2']}, {op:'extract',from:['s1'],pages:'2'}
    ]);
    expect(localPlan('取第1页',['pdf'],'pdf')?.steps[0].from).toEqual(['last']);
    expect(localPlan('从原件提取第1页',['pdf'],'pdf')?.steps[0].from).toEqual(['f1']);
  });

  it('从对话提取实际列名，不误读额外条件、异名列或金额筛选', () => {
    const pair = ['csv','xlsx'];
    const a = localPlan('按照项目编号核对总价是否一致',pair,null);
    expect(a?.steps[0]).toMatchObject({op:'check',rules:{keys:[['项目编号','项目编号']]}});
    const b = localPlan('改为核对数量和备注',pair,'xlsx',a);
    expect(b?.steps[0]).toMatchObject({op:'check',rules:{
      keys:[['项目编号','项目编号']],values:[['数量','数量'],['备注','备注']]
    }});
    expect(localPlan('按合同号核对金额，允许误差3元',pair,null)).toBeUndefined();
    expect(localPlan('用第一份的编号对应第二份的单号，看看金额和实付对不对',pair,null)).toBeUndefined();
    expect(localPlan('按合同号核对金额大于3元的记录',pair,null)).toBeUndefined();
    const c = localPlan('按合同号核对金额，差额超过0.01元才算异常',pair,null);
    expect(c?.steps[0]).toMatchObject({rules:{tolerance:'0.01'}});
    expect(localPlan('误差改为0.02元',pair,'xlsx',c)?.steps[0]).toMatchObject({rules:{tolerance:'0.02'}});
  });

  it('拒绝缺失引用、未使用分支、格式错配和附加指令', () => {
    const convert = {op:'pdf',from:['f1']};
    const merge = {op:'merge',from:['s1','f2']};
    for (const steps of [[merge,convert], [convert,convert], [{...merge,from:['f1','f2']}],
      [convert,{...merge,send:true}], [{...convert,from:['last']}], [convert,{op:'unknown',from:['s1']}]]) {
      expect(() => validatePlan({steps},['png','pdf'],null)).toThrow('invalid_file_action');
    }
    expect(validatePlan({steps:[convert,merge]},['png','pdf'],null).steps).toHaveLength(2);
  });

  it('新批次不能继续拿旧成品选页，也不能省略新附件', async () => {
    const files = [new File(['one'],'a.pdf'),new File(['two'],'b.pdf')];
    for (const ref of ['last','f1']) {
      const result = await executeTask({files,text:'',messages:[],previous:{
        steps:[{op:'extract',from:[ref],pages:'2'}]
      }},new AbortController().signal);
      expect(result.file).toBeUndefined();
      expect(result.review).toBeUndefined();
      expect(result.text).toBeTruthy();
    }
  });
});

describe('文件中心接续两表核对', () => {
  const formats = ['csv','xlsx']
  it('按左右表头确认复合键和异名列，保留引号内的连接词、空白及标点', () => {
    const input = '按编号对应单号、区域核对「数量和价格」对应「实付，含税」、品名，关联键忽略首尾空白，允许数字和文本匹配'
    const plan = localPlan(input,formats,null)
    expect(plan?.steps[0]).toMatchObject({rules:{
      keys:[['编号','单号'],['区域','区域']],values:[['数量和价格','实付，含税'],['品名','品名']],
      trimKeys:true,literal:true
    }})
    expect(localPlan('关联键保留首尾空白，不允许数字和文本匹配', formats, 'xlsx', plan)?.steps[0])
      .toMatchObject({rules:{trimKeys:false,literal:false,keys:[['编号','单号'],['区域','区域']]}})
    for (const query of ['按编号对应单号核对金额并按月汇总','按编号对应单号核对金额，忽略其他条件','按编号对应单号对应键核对数量']) {
      expect(localPlan(query,formats,null)).toBeUndefined()
    }
  })

  it('同名列依实际材料解析，模型不得自行把核对范围扩大到全部同名列', () => {
    const plan = localPlan('按编号对应订单核对其他同名列',formats,null)
    expect(validatePlan(plan,formats,null).steps[0]).toMatchObject({ rules:{values:'common'} })
    expect(() => validatePlan(plan,formats,null,['用户：按编号核对金额'])).toThrow('invalid_file_action')
    expect(localPlan('按编号核对「同名列」',formats,null)?.steps[0]).toMatchObject({rules:{values:[['同名列','同名列']]}})
  })

  it('追问金额差额时保留上一次对原表做的筛选和实际核对来源', () => {
    const before = validatePlan({steps:[
      {op:'collect',from:['f1']},
      {op:'filter',from:['s1'],field:'类型',test:'equals',value:'订金'},
      {op:'export',from:['s2'],as:'xlsx'},
      {op:'check',from:['s3','f2'],rules:{keys:[['编号','编号']],values:[['金额','金额']],trimKeys:false,literal:false}}
    ]},formats,null)
    const next = localPlan('误差改为0.02元',formats,'xlsx',before)!
    expect(next.steps.slice(0,3)).toEqual(before.steps.slice(0,3))
    expect(next.steps[3]).toMatchObject({from:['s3','f2'],rules:{tolerance:'0.02'}})
    expect(before.steps[3]).not.toHaveProperty('rules.tolerance')
  })
})

describe('图片组直接接续',()=>{
  it('本机处理图片组后可以合订、选页，重设字节时仍从原件走同一尺寸规则',()=>{
    const formats=['jpg','png']
    const plan=localPlan('把这些照片长边不超过 600 像素，然后每张压到 .2 MB，转成 WebP',formats,null)
    expect(plan?.steps.map(s=>s.op)).toEqual(['resize','compress'])
    expect(validatePlan(plan,formats,null)).toEqual(plan)
    const revised=localPlan('改成 150 KiB',formats,'other',plan)
    const updated=revised?.steps[1]
    expect(updated?.op).toBe('compress')
    expect(updated?.op==='compress' && imageSpec(updated.request)).toMatchObject({bytes:153600,format:'webp'})
    expect(localPlan('接着转为 PDF，再取第2页',formats,'other',revised)?.steps.slice(-2))
      .toEqual([{op:'pdf',from:['s2']},{op:'extract',from:['s3'],pages:'2'}])
  })
  it('模型不能把并非用户要求的大小或来源混进来，非图文件不能传给图片处理',()=>{
    const step={op:'compress',from:['f1'],request:'压到200KB'}
    const plan={steps:[step,{op:'pdf',from:['s1','f2']}]}
    expect(validatePlan(plan,['jpg','pdf'],null,['用户：把图片压到200KB，与PDF合在一起'])).toEqual(plan)
    for(const text of ['压到1200KB','不要压到200KB','合计压到200KB','只要长边 800px','压到.200KB']){
      expect(()=>validatePlan(plan,['png','pdf'],null,[text])).toThrow()
    }
    expect(()=>validatePlan(plan,['txt','pdf'],null)).toThrow()
    expect(()=>validatePlan({steps:[{...step,bytes:300000}]},['jpg'],null)).toThrow()
    for (const text of ['照片压到.2.2 MB','照片压到1 2 MB','图片压到 200 KB，发到邮箱','图片合计压到 200 KB','把照片缩放到500x700']){
      expect(localPlan(text,['jpg'],null)).toBeUndefined()
    }
  })
})

describe('图片转码只接收本人目标和当批次独立确认',()=>{
  const transparent=new File(['invalid but must not be read before consent'],'甲.png',{type:'image/png'})
  const act=(text:string,pending?:Awaited<ReturnType<typeof executeTask>>['pending'])=>
    executeTask({text,pending,files:[transparent],messages:['用户：'+text]},new AbortController().signal)
  it('先提醒再转换，旧确认不能代用；复合操作和新增材料也不能绕过',async()=>{
    const first=await act('把照片转成 JPEG，质量80%，长边不超过 400 像素')
    expect(first.pending?.jpeg).toBe(true)
    expect(first.file).toBeUndefined()
    expect(first.review).toBeUndefined()
    expect((await act('确认保存',first.pending)).pending?.jpeg).toBe(true)
    expect((await act('取消',first.pending)).pending).toBeUndefined()
    const again=await act('照片长边不超过800像素，然后压到每张 200KB，转成 JPG')
    expect(again.pending?.jpeg).toBe(true)
    const pending=again.pending!
    // 本例用损坏头阻止提前解码，改格式的实际编码由浏览器验证。
    expect(jpegReply(pending.plan,pending.index,'改为 WebP')).toBe('review')
    const changed=pending.plan.steps[pending.index]
    expect(changed.op==='compress' && imageSpec(changed.request)).toMatchObject({format:'webp',bytes:200000})
  })
  it('质量变化保留尺寸和格式；不把编码质量当图片缩放，格式转换不添加体积目标',()=>{
    const before=localPlan('把照片转成 WebP，质量 85%，长边不超过 640 像素',['png'],null)
    const after=localPlan('质量改为 60%',['png'],'webp',before)?.steps[0]
    expect(after?.op==='compress' && imageSpec(after.request)).toMatchObject({format:'webp',edge:640,quality:60,bytes:undefined})
    expect(imageSpec('转成PNG')).toMatchObject({format:'png',edge:16384,bytes:undefined})
    for(const request of ['质量 1000%','质量 8%','质量-30%','图片转成JPEG并删除','图片压到 .3.2 MB，质量80%']){
      expect(imageSpec(request)).toBeUndefined()
    }
  })
})

describe('图片失败后的原位接续',()=>{
  const original=(label:string)=>new File(['x'],label)
  const files=[original('前.pdf'), original('同名.png'),original('同名.png')]
  const pending={imageFailure:{slot:2,count:3,canSkip:true,format:'png'}}
  it('区分第几份和第几张，只改出错的一份，不按名字猜，不静默丢掉其他要求',()=>{
    const fresh=original('替换件.jpg')
    const wrong=imageRepair(pending,files,[fresh],'替换第二份')
    expect(wrong?.files).toEqual(files)
    expect(wrong?.prompt).toBeTruthy()
    const next=imageRepair(pending,files,[fresh],'用这张替换第二张')
    expect(next?.files[1]).toBe(files[1])
    expect(next?.files[2]).toBe(fresh)
    expect(files[2]).not.toBe(fresh)
    expect(imageRepair(pending,files,[fresh],'图片长边600像素')).toBeUndefined()
    expect(imageRepair(pending,files,[],'不要跳过')).toBeUndefined()
    expect(imageRepair(pending,files,[],'跳过这张再改变大小')).toBeUndefined()
    expect(imageRepair(pending,files,[],'跳过第3份')?.files).toHaveLength(2)
    const wait=imageRepair({...pending,imageFailure:{...pending.imageFailure,canSkip:false}},files,[],'跳过')
    expect(wait?.pending.imageFailure.action).toBe('wait')
    expect(imageRepair(wait?.pending,files,[fresh],'')?.files[2]).toBe(fresh)
  })
  it('保留独立 PDF 选页引用；合订后按页码选取时不能跳过图片改变页义',()=>{
    const resize={op:'resize' as const,from:['f2','f1'],request:'图片宽度300像素'}
    const page={op:'extract' as const,from:['f3'],pages:'2'}
    const pdf={op:'pdf' as const,from:['s1','s2']}
    const next=omitImage({steps:[resize,page,pdf]},0)
    expect(next?.steps.map(s=>s.from)).toEqual([['f1'],['f2'],['s1','s2']])
    expect(omitImage({steps:[resize,page,pdf,{...page,from:['s3']}]},0)).toBeUndefined()
    expect(omitImage({steps:[{...resize,from:['f1']}]},0)).toBeUndefined()
  })
})

it('只有明确指代当前唯一 Word 的转换才在本机接续，不漏掉选页和附加条件',()=>{
  for (const text of ['把刚才那份转成 PDF','请把刚生成的 Word 也另存为 PDF','上一版转 PDF']){
    expect(localPlan(text,['docx'],'docx')).toEqual({steps:[{op:'pdf',from:['f1']}]})
    expect(localPlan(text,['docx','txt'],'docx')).toBeUndefined()
    expect(localPlan(text,['docx'],null)).toBeUndefined()
  }
  expect(localPlan('把刚才那份转成 PDF，然后只保留第2页',['docx'],'docx')).toEqual({steps:[
    {op:'pdf',from:['f1']},{op:'extract',from:['s1'],pages:'2'}
  ]})
  for(const text of ['不要把刚才那份转成 PDF','刚才那份怎么转 PDF？','把刚才那份转成 PDF 并发送给我','把刚才那份转成 PDF，再'])
    expect(localPlan(text,['docx'],'docx')).toBeUndefined()
})
