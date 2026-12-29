const deskOrigin = 'https://pingxingxian.space';
const handshake = 'pingx-file-center:v1';
let active = false;

/** 只处理工作台交给本页的 File 副本。不解析 URL 参数，不读取登录信息或访问业务接口。 */
async function run(data: unknown, signal: AbortSignal) {
  // 直接交付只接受本机工作台完成筛选后的段落，不能夹带原文件或任意页面参数。
  if (data && typeof data==='object' && 'op' in data && data.op==='publish-pdf' &&
      Object.keys(data).length===3 && 'files' in data && Array.isArray(data.files) && !data.files.length && 'paragraphs' in data) {
    const {publishPdf}=await import('./toPdf')
    return {file:await publishPdf(data.paragraphs,signal)}
  }
  if (!data || typeof data !== 'object' || !('op' in data) || !('files' in data) ||
      !Array.isArray(data.files) || !data.files.length || !data.files.every(file => file instanceof File))
    throw new Error('invalid');
  const files: File[] = data.files;
  // 同一对话的原件、最近一次成品只在内存传递；旧版工作台的单步协议仍可独立使用。
  if ((data.op === 'conversation' || data.op==='workspace') && 'text' in data && typeof data.text === 'string' &&
      'messages' in data && Array.isArray(data.messages) && data.messages.length <= 6 &&
      data.messages.every(message => typeof message === 'string') &&
      (!('last' in data) || data.last === undefined || data.last instanceof File)) {
    const { executeTask, validatePlan } = await import('./execute');
    const { readLayout } = await import('./jsonLayout');
    const { formatOf, repeatRequest } = await import('./intent');
    const last = 'last' in data && data.last instanceof File ? data.last : undefined;
    let previous;
    // 换批只能复用已执行的步骤，不得携带旧的收费授权、未决映射或模型判断。
    if (data.op==='workspace' && 'previous' in data && data.previous &&
        (!repeatRequest(data.text) || last || ('pending' in data && data.pending) ||
        ('decision' in data && data.decision) || ('approvedLayout' in data && data.approvedLayout))) throw new Error('invalid');
    // 只有明确改写已交付的普通导出时才允许带入上批步骤，不能夹带成品、旧模型决定或字段许可。
    const {hasRevision}=await import('./batchRevision')
    const revising=data.op==='conversation' && !last && !('decision' in data && data.decision) &&
      !('pending' in data && data.pending) && !('approvedLayout' in data && data.approvedLayout) && hasRevision(data.messages)
    if ((last || repeatRequest(data.text) || revising) && 'previous' in data && data.previous) {
      try {
        previous = validatePlan(data.previous, files.map(formatOf), last ? formatOf(last) : null,
          undefined,undefined,data.op==='workspace');
      } catch {
        // 换批重跑必须完整适配。接续时 last 已换成新成品，旧计划可能不再适用；
        // 仅丢弃不能复用的旧参数，本轮仍须按实际文件独立验参。
        if (!last || repeatRequest(data.text)) return { text: '你想怎么处理这些文件？' };
      }
    }
    // pending 只在同一个文件会话中往返，接续时执行器重新核实整份计划和已决步骤。
    const pending = 'pending' in data && data.pending && typeof data.pending === 'object' ?
      data.pending as import('./mergeDecision').PendingMerge : undefined;
    // 工作台仅在本人已经批准的决定中附上原预览，不跨次缓存。
    const approvedLayout = 'approvedLayout' in data && data.approvedLayout !== undefined
      ? readLayout(data.approvedLayout,files.map(formatOf)) : undefined;
    return executeTask({ files, workspace:data.op==='workspace', last, approvedLayout, text: data.text, messages: data.messages, previous, pending,
      decision: 'decision' in data ? data.decision : undefined }, signal);
  }
  // 仅本次成品副本，绝不按地址读取或回传整份工作簿。列名与行位置再由同一个预览线程核对。
  if (data.op==='result' && files.length===1 && /\.xlsx$/i.test(files[0].name) && Object.keys(data).length===4 &&
      'columns' in data && Array.isArray(data.columns) && 'link' in data && typeof data.link==='string') {
    const {readSnapshot}=await import('./readSnapshot');
    return {items:await readSnapshot(files[0],signal,{columns:data.columns,link:data.link})};
  }
  if (data.op === 'pdf' && Object.keys(data).length === 2) {
    const { toPdf } = await import('./toPdf');
    return { file: await toPdf(files, signal) };
  }
  if (files.length !== 2) throw new Error('invalid');
  if (data.op === 'headers' && Object.keys(data).length === 2) {
    const { sheetHeaders } = await import('./checkSheets');
    return { headers: await sheetHeaders(files, signal) };
  }
  if (data.op === 'check' && 'rules' in data && Object.keys(data).length === 3) {
    const { checkSheets } = await import('./checkSheets');
    return checkSheets(files, data.rules, signal);
  }
  throw new Error('invalid');
}

/** 每个临时窗口只接受一次指定父窗口的握手。所有数据都在专用端口传输，完成后不接受复用。 */
function connect(event: MessageEvent) {
  if (active || parent === window || event.source !== parent || event.origin !== deskOrigin ||
      event.data !== handshake || event.ports.length !== 1) return;
  active = true;
  window.removeEventListener('message', connect);
  const port = event.ports[0];
  // 只接受既有工作台父窗口；目录选择有独立端口协议，不进入文件执行分支。
  if (location.hash==='#web-input') {
    void import('./web-input/webFrame').then(module=>module.mountWeb(port)).catch(()=>port.postMessage('failed'))
    return
  }
  if (location.hash==='#folder') {
    void import('./folderFrame').then(module=>module.mountFolder(port)).catch(()=>port.postMessage('failed'))
    return
  }
  const request = new AbortController();
  const finish = () => {
    request.abort();
    clearTimeout(timer);
    port.close();
  };
  const timer = window.setTimeout(finish, 130000);
  window.addEventListener('pagehide', finish, { once: true });
  port.onmessageerror = finish;
  port.onmessage = async ({ data }) => {
    port.onmessage = cancel => { if (cancel.data === 'cancel') finish(); };
    try {
      const result = await run(data, request.signal);
      if (!request.signal.aborted) port.postMessage({ ok: true, ...result });
    } catch (error) {
      // 不跨域转发异常对象、文件名、原文或调试信息。
      const reason = error instanceof Error ? error.message : '';
      const rules = ['missing_column', 'duplicate_column', 'invalid_rules'];
      const pdfErrors = ['outside', 'encrypted', 'restricted', 'syntax', 'timeout'];
      if (!request.signal.aborted) port.postMessage({ ok: false,
        reason: rules.includes(reason) ? 'mapping' : pdfErrors.includes(reason) ? reason : 'failed' });
    } finally {
      finish();
    }
  };
  port.postMessage(handshake);
}

window.addEventListener('message', connect);
export {};
