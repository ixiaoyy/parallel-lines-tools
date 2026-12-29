import { readLayout } from './jsonLayout';
import type { Context as FileContext } from './intent';

const desk = 'https://pingxingxian.space';
type Failure = 'unavailable' | 'cancelled' | 'not_sent' | 'unknown';
let active = false;
const formats = new Set(['png', 'jpg', 'jpeg', 'webp', 'txt', 'docx', 'pdf', 'csv', 'xlsx', 'json', 'other']);

/** 兼容旧三字段协议；可选结构只接受本次 JSON 的字段路径。拒绝额外字段或稀疏数组，重新构造快照，不透传原对象。 */
function readContext(value: unknown): FileContext | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== ('layout' in value ? 4 : 3) ||
      Object.keys(value).some(key => !['messages', 'formats', 'last', 'layout'].includes(key)) ||
      !('messages' in value) || !('formats' in value) || !('last' in value)) return;
  const { messages, formats: files, last } = value;
  const format = (item: unknown): item is string => typeof item === 'string' && formats.has(item);
  if (!Array.isArray(messages) || !messages.length || messages.length > 6 ||
      !Array.isArray(files) || files.length > 20 || (last !== null && !format(last)) ||
      Object.keys(messages).length !== messages.length || Object.keys(files).length !== files.length) return;
  const turns = [...messages], types = [...files];
  if (!types.every(format) || !turns.every(item => typeof item === 'string' && item.trim() &&
      item.length <= 8192 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(item))) return;
  if ('layout' in value) {
    const layout = readLayout(value.layout,types)
    if (!layout) return
    return { messages: turns, formats: types, last, layout }
  }
  return { messages: turns, formats: types, last };
}

/** 只能由用户手势同步开启主站确认窗口。一次授权只接收一份已校验的判断，本页继续用原件处理。 */
export function requestFileReview(context: FileContext, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const fail = (reason: Failure) => reject(new Error('file_review_' + reason));
    if (signal.aborted) return fail('cancelled');
    const snapshot = readContext(context);
    if (!snapshot || active || window.top !== window || location.origin !== 'https://tools.pingxingxian.space') {
      return fail('unavailable');
    }
    let popup: Window | null;
    try { popup = window.open(desk + '/desk/#file-review-v1', '_blank'); }
    catch { return fail('unavailable'); }
    if (!popup) return fail('unavailable');
    active = true;
    const started = Date.now();
    let port: MessagePort | undefined;
    let approved = false;
    let finished = false;

    function finish(reason?: Failure, result?: unknown) {
      if (finished) return;
      finished = true;
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('message', connect);
      window.removeEventListener('pagehide', cancel);
      signal.removeEventListener('abort', cancel);
      port?.postMessage(reason ? 'close' : 'received');
      port?.close();
      if (reason) fail(reason);
      else resolve(result);
    }

    function cancel() {
      finish(approved ? 'unknown' : 'cancelled');
    }

    function connect(event: MessageEvent) {
      if (finished || port || event.origin !== desk || event.source !== popup ||
          event.data !== 'file-review-ready-v1' || event.ports.length !== 1) return;
      if (Date.now() - started > 20000) return finish('unavailable');
      window.removeEventListener('message', connect);
      port = event.ports[0];
      port.onmessageerror = cancel;
      port.onmessage = ({ data }) => {
        if (finished || !port) return;
        if (Date.now() - started > 300000 || signal.aborted) return cancel();
        if (data === 'close') return cancel();
        if (data === 'not-sent') return finish('not_sent');
        // 用户在主站确认时再核对工具箱仍在等本次请求，旧窗口不能单方发起生成。
        if (data === 'confirm' && !approved && !signal.aborted && !popup?.closed) {
          approved = true;
          port.postMessage('continue');
          return;
        }
        if (approved && data?.type === 'accepted' && data.result && typeof data.result === 'object') {
          finish(undefined, data.result);
          return;
        }
        finish(approved ? 'unknown' : 'unavailable');
      };
      port.postMessage(snapshot);
    }

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      if (popup.closed || elapsed > 300000) cancel();
      else if (!port && elapsed > 20000) finish('unavailable');
    }, 500);
    window.addEventListener('message', connect);
    window.addEventListener('pagehide', cancel);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
