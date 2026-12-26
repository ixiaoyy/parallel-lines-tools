import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { summaryOf, type Analysis } from './monthly';

const desk = 'https://pingxingxian.space';
type State = 'idle' | 'opening' | 'review' | 'submitted' | 'received' | 'closed' | 'unavailable' | 'unknown';

interface Props {
  data: Analysis;
  zh: boolean;
  value: string;
  onChange: (value: string) => void;
}

/** 仅在用户明确打开工作台时建一次临时通道。原表、列名、商品名称、令牌均不跨站。 */
export default function Explanation({ data, zh, value, onChange }: Props) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [state, setState] = useState<State>('idle');
  const dispose = useRef<(() => void) | null>(null);
  const summary = summaryOf(data);
  const preview = [
    msg('月份 · 金额 · 计入行数', 'Month · Amount · Rows'),
    ...summary.months.map(([month, cents, n]) => [month, (Number(cents) / 100).toFixed(2), n].join(' · ')),
    ...(summary.drops.length ? [msg('降额居前的分组 · 上月 → 本月（变动）', 'Largest drops · Prior → Current (change)')] : []),
    ...summary.drops.map(([m, id, prior, current, delta]) =>
      m + ' · P' + id + ' · ' + (Number(prior) / 100).toFixed(2) + ' → ' +
      (Number(current) / 100).toFixed(2) + ' (' + (Number(delta) / 100).toFixed(2) + ')'),
    msg('共 ' + summary.periods + ' 期，异常 ' + summary.invalid + ' 行，移出 ' + summary.removed + ' 行。',
      summary.periods + ' periods · Invalid: ' + summary.invalid + ' · Removed: ' + summary.removed)
  ].join('\n');
  const waiting = state === 'opening' || state === 'review' || state === 'submitted';
  const locked = waiting || state === 'received' || state === 'unknown';

  useEffect(() => {
    const leave = () => dispose.current?.();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  /** 新标签只打开固定主站页面。核对来源窗口和来源站点后，使用该窗口交付的专用消息端口。 */
  function request() {
    if (locked || dispose.current) return;
    if (window.location.origin !== 'https://tools.pingxingxian.space') return setState('unavailable');
    const popup = window.open(desk + '/desk/#monthly-review-v1', '_blank');
    if (!popup) return setState('unavailable');
    setState('opening');
    let port: MessagePort | undefined;
    let submitted = false;
    const started = Date.now();

    function finish(next: State) {
      if (dispose.current !== cancel) return;
      window.removeEventListener('message', connect);
      window.clearInterval(timer);
      port?.postMessage('close');
      port?.close();
      dispose.current = null;
      setState(next);
    }
    const cancel = () => finish(submitted ? 'unknown' : 'closed');
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      if (!port && elapsed > 20000) finish('unavailable');
      else if (popup.closed || elapsed > 300000) cancel();
    }, 1000);

    function connect(event: MessageEvent) {
      if (event.origin !== desk || event.source !== popup || event.data !== 'monthly-review-ready-v1' ||
          port || event.ports.length !== 1 || dispose.current !== cancel) return;
      window.removeEventListener('message', connect);
      port = event.ports[0];
      port.onmessage = ({ data: reply }) => {
        if (dispose.current !== cancel) return;
        if (reply === 'submitting') {
          submitted = true;
          setState('submitted');
        } else if (reply === 'not-sent') {
          finish('closed');
        } else if (reply === 'close') cancel();
        else if (submitted && reply?.type === 'accepted' && typeof reply.text === 'string' &&
                 reply.text.trim() && reply.text.length <= 4000) {
          onChange(reply.text);
          finish('received');
        }
      };
      port.postMessage(summary);
      setState('review');
    }
    dispose.current = cancel;
    window.addEventListener('message', connect);
  }

  const status = {
    idle: '',
    opening: msg('正在打开工作台…', 'Opening Desk…'),
    review: msg('请在工作台核对摘要和费用。尚未请求模型。', 'Review the summary and charges in Desk. No model request yet.'),
    submitted: msg('等待工作台确认采用。不要重复生成。', 'Waiting for review in Desk. Do not resubmit.'),
    received: msg('解读已带回。请核对后导出，商品代号见分组对比。', 'Review the returned notes before exporting. Product codes are in Groups.'),
    closed: msg('已关闭。仍可手动填写说明并导出。', 'Closed. You can still write your own notes and export.'),
    unavailable: msg('未连接工作台。请检查弹窗权限和两站版本，或使用手动说明。', 'Desk unavailable. Check pop-up permissions and site versions, or add notes manually.'),
    unknown: msg('请求可能已提交，未自动重试。请先核对钱包记录。', 'The request may have been submitted. Check your wallet before retrying.')
  };

  return (
    <Stack spacing={1.5}>
      <TextField label={msg('报告说明（可选）', 'Report notes (optional)')} fullWidth multiline minRows={2} maxRows={8}
        value={value} onChange={event => onChange(event.target.value)}
        inputProps={{ maxLength: 4000 }} disabled={waiting} />
      <details>
        <summary style={{ cursor: 'pointer' }}>{msg('可选：用工作台 AI 解读汇总', 'Optional: explain the summary with Desk AI')}</summary>
        <Stack spacing={1.25} mt={1.5}>
          <Typography variant="body2">
            {msg('只把最近 12 期汇总、降额最大的 5 项代号及变动、异常和移出数量交给工作台，不传原件和名称。工作台再次确认才调用一次模型，按本人额度计费。采用解读将替换上方说明。',
              'Share only the last 12 observed months, five largest drops by code, and exception counts. No source files or names. Confirm separately in Desk for one billed request. Accepting replaces your notes.')}
          </Typography>
          <Typography component="pre" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13 }}>
            {preview}
          </Typography>
          <Button variant="outlined" disabled={locked} onClick={request}>
            {msg('打开工作台核对摘要', 'Review summary in Desk')}
          </Button>
          {waiting && <Button onClick={() => dispose.current?.()}>{msg('取消连接', 'Disconnect')}</Button>}
          {status[state] && <Alert severity={state === 'unknown' || state === 'unavailable' ? 'warning' : 'info'}>
            {status[state]}
          </Alert>}
        </Stack>
      </details>
    </Stack>
  );
}
