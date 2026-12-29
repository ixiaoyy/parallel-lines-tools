import { workspaceReview,type Delivery } from './workspaceReview'
import { hasRevision } from './batchRevision'
import { listInput, type ListAnswer } from './listQuery'
import type { Joint, Repeat } from './workspaceRepeat'
import type { FileTask } from './execute'
import { readLayout } from './jsonLayout';
import type { Context as FileContext } from './intent';

const desk = 'https://pingxingxian.space';
type Failure = 'save_unknown' | 'failed' | 'unavailable' | 'cancelled' | 'not_sent' | 'unknown';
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

type Response={filter?:unknown;decision?:unknown;delivery?:Delivery;rerun?:Repeat;answer?:ListAnswer}

/** 只能由用户手势同步开启主站确认窗口。一次授权只接收一份已校验的判断，本页继续用原件处理。 */
export function requestFileReview(context:FileContext,signal:AbortSignal,task:FileTask,repeat?:Repeat,lists?:Joint,folder=false): Promise<Response> {
  return new Promise((resolve, reject) => {
    const fail = (reason: Failure) => reject(new Error('file_review_' + reason));
    if (signal.aborted) return fail('cancelled');
    const snapshot = readContext(context);
    if (!snapshot || (repeat || lists) && (snapshot.layout || snapshot.last) || lists && (repeat || snapshot.formats.length) ||
        folder && (repeat || lists || snapshot.layout || snapshot.formats.length || snapshot.last || snapshot.messages.length!==1) ||
        active || window.top !== window && !(folder && location.pathname==='/file-runtime.html' && location.hash==='#folder') || location.origin !== 'https://tools.pingxingxian.space') {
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
    const query=lists && listInput(lists,snapshot)
    let supportsFolder=false
    let supportsRevision=false,supportsChanges=false,supportsLists=false,supportsWork=false,supportsRepeat=false,settled=false
    const local=new AbortController()
    const work=workspaceReview(task,snapshot,local.signal,repeat)
    let finished = false;

    function finish(reason?: Failure, result?: Response) {
      if (finished) return;
      finished = true;
      local.abort();
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('message', connect);
      window.removeEventListener('pagehide', cancel);
      signal.removeEventListener('abort', cancel);
      port?.postMessage(reason ? 'close' : 'received');
      port?.close();
      // 已通知待办卡写入却没收到回执时，不把关闭窗口解释成未写入。
      if (reason) fail(work.saving ? 'save_unknown' : reason);
      else resolve(result ?? {});
    }

    function cancel() {
      finish(approved && !settled && !repeat ? 'unknown' : 'cancelled');
    }

    function connect(event: MessageEvent) {
      if (finished || port || event.origin !== desk || event.source !== popup) return;
      // 新工作台先声明支持联合处理；旧窗口继续使用原三字段协议。
      if (event.data==='file-review-folder-v1') { supportsFolder=true;return }
      if (event.data==='file-review-revise-v1') { supportsRevision=true;return }
      if (event.data==='file-review-lists-v1') { supportsLists=true;return }
      if (event.data==='file-review-repeat-v2') { supportsChanges=true;return }
      if (event.data==='file-review-repeat-v1') { supportsRepeat=true;return }
      if (event.data==='file-review-workspace-v1') { supportsWork=true;return }
      if (event.data !== 'file-review-ready-v1' || event.ports.length !== 1) return;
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
          port.postMessage(query?.payload ?? 'continue');
          return;
        }
        if (folder) {
          if (!approved || data?.type!=='folder-result') return cancel()
          return finish(undefined,{filter:data.filter})
        }
        if (query) {
          if (!approved || data?.type!=='list-result') return cancel()
          settled=true
          try { finish(undefined,{answer:query.result(data)}) }
          catch { finish('failed') }
          return
        }
        if (approved && supportsWork && data?.type==='failed') return finish('failed')
        if (approved && supportsWork && (settled || data?.type==='read')) {
          // 模型已成功返回，此后的取消或读取失败不属于钱包状态未知。
          settled=true
          void work.handle(data,message=>{
            if (!finished && !signal.aborted && !popup?.closed) port?.postMessage(message)
          }).then(delivery=>{if (delivery) finish(undefined,{delivery,rerun:work.rerun})},()=>finish('failed'))
          return
        }
        if (!repeat && approved && data?.type === 'accepted' && data.result && typeof data.result === 'object') {
          finish(undefined, {decision:data.result});
          return;
        }
        finish(approved && !repeat ? 'unknown' : 'unavailable');
      };
      // 目录规划绝不降级成普通文件规划；旧窗口不支持时不发送。
      if (folder) {
        if (!supportsFolder) return finish('unavailable')
        port.postMessage({type:'folder-filter-v1',context:snapshot})
        return
      }
      if (query) {
        if (!supportsLists) return finish('unavailable')
        port.postMessage({type:'workspace-lists-v1',context:snapshot})
        return
      }
      // 局部修改不能降级成普通文件请求，旧窗口可能丢掉上批条件或把批次误判为纯重做。
      if (task.workspace || repeat && hasRevision(context.messages)) {
        if (!supportsRevision || !supportsWork) return finish('unavailable')
        if (!repeat) {
          port.postMessage({type:'workspace-revise-v1',context:snapshot})
          return
        }
      }
      // 旧工作台不能安全重做，不能降级到一次新的模型请求。
      if (repeat) {
        if (!supportsWork || !supportsRepeat) return finish('unavailable')
        // 不兼容时停止，绝不能只跑原要求，或重新发起付费规划。
        if (repeat.changes?.length) {
          if (!supportsChanges) return finish('unavailable')
          port.postMessage({type:'workspace-repeat-v2',context:snapshot,plan:repeat.actions,changes:repeat.changes})
        } else port.postMessage({type:'workspace-repeat-v1',context:snapshot,plan:repeat.actions})
        return
      }
      port.postMessage(supportsWork ? {type:'workspace-v1',context:snapshot,sheet:work.sheet} : snapshot);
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
