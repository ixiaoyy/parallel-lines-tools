import { expect, it } from 'vitest'
import { projection,resultItems } from './resultSource'

const result={name:'结果',sheet:{headers:['名称','网址','私下备注'],rows:[
  [{value:'试用'},{value:'https://example.org/'},{value:'私有值'}],
  [{value:'试用'},{value:'https://example.org/'},{value:'仅本机'}],
  [{value:false},{value:'https://example.org/a'},{value:0}],
]}}
const sources={name:'来源',sheet:{headers:['结果行号','原始位置'],rows:[
  [{value:2},{value:'甲'}],[{value:2},{value:'乙'}],[{value:3},{value:'丙'}],[{value:4},{value:'丁'}],
]}}
const tables=[result,{...result,name:'处理记录'},sources,{...result,name:'已移出'}]
it('成品逐行取数，保留重复记录和所有来源，不扫描其他页的取舍记录',()=>{
  const items=resultItems(tables,projection({columns:['名称'],link:'网址'}))
  expect(items).toEqual([
    {title:'试用',url:'https://example.org/',origins:['甲','乙']},
    {title:'试用',url:'https://example.org/',origins:['丙']},
    {title:'false',url:'https://example.org/a',origins:['丁']},
  ])
  const links=resultItems(tables,{columns:[],link:'网址'})
  expect(links[0].title).toBe(links[0].url)
  expect(JSON.stringify(links)).not.toContain('私有值')
  expect(resultItems(tables,{columns:['私下备注'],link:''})[2].title).toBe('0')
})
it('不拿缺失的列、空标题或其他工作表伪造成品',()=>{
  for(const columns of [['名称','名称'],['网址'],['']]) expect(()=>projection({columns,link:'网址'})).toThrow()
  expect(()=>resultItems(tables,{columns:['名'],link:''})).toThrow('missing_column')
  expect(()=>resultItems([sources],{columns:[],link:''})).toThrow()
  expect(()=>resultItems([result],{columns:['名称'],link:''})).toThrow()
})
