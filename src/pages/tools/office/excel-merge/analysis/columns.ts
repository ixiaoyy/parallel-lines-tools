/** 只有唯一、明确的候选才预填，重名或缺少列时让用户选择。 */
function suggest(names: string[], pattern: RegExp, none = -1) {
  const matches = names.map((name, i) => pattern.test(name) ? i : -1).filter(i => i >= 0);
  return matches.length === 1 ? matches[0] : none;
}

/** 手动页面和文件对话共用列名候选。缺失或多项命中时返回未确定，不选第一列代替。 */
export function suggestColumns(names: string[]) {
  return {
    date: suggest(names, /^(日期|销售日期|月份|交易日期|订单日期|下单日期|年月|date|month|order date|下单时间|订单时间|交易时间|销售时间|order time)$/i),
    group: suggest(names, /^(商品|商品名称|商品编号|商品名|产品|产品名称|品类|项目|部门|分类|product|item|sku|group|category)$/i, -2),
    amount: suggest(names, /^(金额|销售额|销售金额|收入|支出|费用|实付金额|金额\(元\)|金额（元）|sales|amount|revenue)$/i)
  }
}
