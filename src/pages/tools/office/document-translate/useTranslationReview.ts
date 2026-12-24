import { useEffect, useRef, useState } from 'react';
import { parseReply, type Draft, type packet } from './model';

const desk = 'https://pingxingxian.space';
type State = 'idle' | 'opening' | 'review' | 'submitted' | 'received' | 'closed' | 'unavailable' | 'unknown';

/** 工具箱不持有主站令牌。只从主动打开的固定主站窗口接收一次性端口。 */
export function useTranslationReview(receive: (items: Map<number, Draft>) => void) {
  const [state, setState] = useState<State>('idle');
  const dispose = useRef<(() => void) | null>(null);
  const locked = state === 'unknown';
  const waiting = state === 'opening' || state === 'review' || state === 'submitted';

  useEffect(() => {
    const cancel = () => dispose.current?.();
    window.addEventListener('pagehide', cancel);
    return () => { window.removeEventListener('pagehide', cancel); cancel(); };
  }, []);

  /** 发给工作台仅用于预览。工作台再次确认前不调用模型，已提交后失联不自动重试。 */
  function open(data: NonNullable<ReturnType<typeof packet>>) {
    if (dispose.current || locked) return;
    if (location.origin !== 'https://tools.pingxingxian.space') return setState('unavailable');
    const popup = window.open(desk + '/desk/#translation-review-v1', '_blank');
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
      if (popup.closed || elapsed > 300000) cancel();
      else if (!port && elapsed > 20000) finish('unavailable');
    }, 1000);

    function connect(event: MessageEvent) {
      if (event.origin !== desk || event.source !== popup || event.data !== 'translation-review-ready-v1' ||
          port || event.ports.length !== 1 || dispose.current !== cancel) return;
      window.removeEventListener('message', connect);
      port = event.ports[0];
      port.onmessage = ({ data: reply }) => {
        if (dispose.current !== cancel) return;
        if (reply === 'submitting') { submitted = true; setState('submitted'); }
        else if (reply === 'not-sent') finish('closed');
        else if (reply === 'close') cancel();
        else if (submitted && reply?.type === 'accepted' && typeof reply.text === 'string') {
          const accepted = parseReply(reply.text, data.items.map(item => item.id));
          if (!accepted) { finish('unknown'); return; }
          receive(accepted);
          finish('received');
        }
      };
      port.postMessage(data);
      setState('review');
    }
    dispose.current = cancel;
    window.addEventListener('message', connect);
  }
  return { state, waiting, locked, open, cancel: () => dispose.current?.() };
}
