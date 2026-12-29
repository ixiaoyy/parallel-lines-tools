import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Button, Stack } from '@mui/material';
import type { FileRecipe } from './workflowRecipe';

const deskOrigin = 'https://pingxingxian.space';

/** 原表和成品从未进入这个组件。只将已成功执行的规则交给固定工作台窗口预览。 */
export type RecipeAction={open:(name?:string)=>void}
export default forwardRef<RecipeAction,{recipe:FileRecipe|null;zh:boolean}>(function RecipeSave({recipe,zh},ref) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [status, setStatus] = useState<'idle' | 'opening' | 'review' | 'saved' | 'failed' | 'closed'>('idle');
  const stop = useRef<(() => void) | undefined>();
  const active = status === 'opening' || status === 'review';

  useEffect(() => {
    const cancel = () => stop.current?.();
    window.addEventListener('pagehide', cancel);
    return () => { window.removeEventListener('pagehide', cancel); cancel(); };
  }, []);

  // 文件对话和成品按钮使用同一次交接；只带本人指定的规则名称。
  useImperativeHandle(ref,()=>({open}))
  function open(name?:string) {
    if (!recipe || stop.current) return;
    if (window.location.origin !== 'https://tools.pingxingxian.space') { setStatus('failed'); return; }
    const popup = window.open(deskOrigin + '/desk/#save-sheet-recipe-v1', '_blank');
    if (!popup) { setStatus('failed'); return; }
    const snapshot = name && recipe.type==='pingx-json-export-v1' ? {name,recipe} : recipe;
    setStatus('opening');
    let port: MessagePort | undefined;
    const started = Date.now();
    const cancel = () => finish('closed');
    stop.current = cancel;

    function finish(next: 'saved' | 'failed' | 'closed') {
      if (stop.current !== cancel) return;
      stop.current = undefined;
      window.removeEventListener('message', connect);
      window.clearInterval(timer);
      if (next !== 'saved') port?.postMessage('close');
      port?.close();
      setStatus(next);
    }

    function connect(event: MessageEvent) {
      if (stop.current !== cancel || event.origin !== deskOrigin || event.source !== popup ||
          event.data !== 'pingx-save-sheet-recipe-ready-v1' || event.ports.length !== 1 || port) return;
      window.removeEventListener('message', connect);
      port = event.ports[0];
      port.onmessage = ({ data }) => {
        if (data === 'saved') finish('saved');
        else if (data === 'close') finish('closed');
      };
      port.postMessage(snapshot);
      setStatus('review');
    }

    window.addEventListener('message', connect);
    const timer = window.setInterval(() => {
      if (popup.closed) finish('closed');
      else if (Date.now() - started > (port ? 300000 : 20000)) finish('failed');
    }, 800);
  }

  return <Stack spacing={1} alignItems="flex-start">
    <Button variant="outlined" disabled={!recipe || active || status === 'saved'} onClick={()=>open()}>
      {msg('保存为我的工具', 'Save as my tool')}
    </Button>
    {!recipe && <Alert severity="info">{msg('当前字段名或映射超出可保存的规则范围，成品仍可下载。', 'These column rules cannot be saved. The result is still downloadable.')}</Alert>}
    {active && <Alert severity="info">{msg('请在工作台核对并命名。只交接规则，不包含原文件、文件名、数据行或成品。', 'Review and name the tool in Desk. Only rules are transferred; no files, file names, data rows or results.')}</Alert>}
    {status === 'saved' && <Alert severity="success">{msg('已保存。下次从工作台「快捷库 → 我的工具」选择。', 'Saved. Find it under Quick Library → My tools in Desk.')}</Alert>}
    {status === 'closed' && <Alert severity="info">{msg('保存窗口已关闭，原导出结果不受影响。', 'The save window closed. The export is unchanged.')}</Alert>}
    {status === 'failed' && <Alert severity="warning">{msg('未连上工作台。请检查弹窗权限和两站版本，成品仍可下载。', 'Desk could not be reached. Check pop-up permissions and both versions. The result is still downloadable.')}</Alert>}
    {active && <Button onClick={() => stop.current?.()}>{msg('取消交接', 'Cancel transfer')}</Button>}
  </Stack>;
})
