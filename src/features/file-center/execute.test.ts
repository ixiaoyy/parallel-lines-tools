import { describe, expect, it } from 'vitest';
import { executeTask, validatePlan } from './execute';
import { localPlan, simplePdf } from './intent';

describe('文件中心与工作台共用的处理约定', () => {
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
