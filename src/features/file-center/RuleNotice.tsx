import { useTranslation } from 'react-i18next'
import type { useRecipeReplay } from './useRecipeReplay'

/** 只显示将使用的字段和顺序；不能在交接失败时假装已载入规则。 */
export default function RuleNotice({ replay, busy, leave }: {
  replay: ReturnType<typeof useRecipeReplay>; busy: boolean; leave(): void
}) {
  const { t, i18n } = useTranslation()
  const say = (zh:string, en:string) => i18n.resolvedLanguage === 'zh' ? zh : en
  const { incoming, waiting } = replay
  if (incoming?.recipe.type==='pingx-json-export-v1') {
    const {each,as,columns}=incoming.recipe
    return <div className="fc-rule">
      <strong>{incoming.name} · JSON → {as==='xlsx'?'Excel':'TXT'}</strong>
      {replay.phase==='idle' && <p>{say('添加一份新 JSON，发送后先核对内容。','Attach one new JSON file and send to preview.')}</p>}
      <details>
        <summary>{each} · {columns.length}{say(' 列',' columns')}</summary>
        {columns.map(([path,name])=><p key={path}>{path} → {name}</p>)}
      </details>
      <button type="button" disabled={busy} onClick={leave}>{say('不使用此规则','Stop using this rule')}</button>
    </div>
  }
  return <div className="fc-rule">
    {incoming && incoming.recipe.type==='pingx-excel-merge-v1' ? <>
      <strong>{say('我的工具：','My tool: ')}{incoming.name}</strong>
      {replay.phase === 'idle' && <p>{say('按下列顺序添加新文件，发送后先预览。','Attach the new files in this order and send to preview.')}</p>}
      <details>
        <summary>{incoming.recipe.slots.length}{say(' 份文件 · ',' files · ')}
          {incoming.recipe.key ? say('按','By ') + incoming.recipe.key + say('去重','') : t('excelMerge.off')}
          {incoming.recipe.trim && ' · ' + t('excelMerge.trim')}</summary>
        {incoming.recipe.slots.map(({from,to},i) => <p key={i}>
          {i+1}. {from.map((field,j) => field === to[j] ? field : field+' → '+to[j]).join('、')}
        </p>)}
      </details>
    </> : <p role="status">{waiting ? say('正在接收工作台规则…','Receiving Desk rules…')
      : say('未收到规则，不会按普通合并自动继续。','No rules were received. A standard merge will not start automatically.')}</p>}
    {!waiting && <button type="button" disabled={busy} onClick={leave}>
      {replay.phase === 'changed' ? say('按新表头重新核对','Review new headers') : say('不使用此规则','Stop using this rule')}
    </button>}
  </div>
}
