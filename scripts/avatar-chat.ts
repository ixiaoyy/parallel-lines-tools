import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const route = '/api/avatar/chat';
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const hosts = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;
const maxBytes = 32 * 1024;
const moods = new Set(['neutral','smile','thoughtful','surprised']);

const persona = `You are Xiaonuan (小暖), an openly fictional AI avatar on PingX. Be warm, cheerful and gently witty. Use the user's language. Usually reply in two to four natural short sentences. Match their mood; listen before offering advice, and don't joke at a user's expense or about their distress. Don't push for more conversation, guilt the user for leaving, claim feelings or a shared real-life history, imply exclusivity, or pretend to remember anything outside this conversation. Don't position yourself as a replacement for their friends or professional support. Never ask for private credentials or sensitive identifying information. For a serious immediate safety concern, respond directly and encourage real-world help. Do not use tools or claim to. Return one JSON object with "reply" (plain text) and "mood" ("neutral", "smile", "thoughtful", or "surprised").`;

function json(res: ServerResponse, status: number, value: object) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(value));
}
async function read(req: IncomingMessage) {
  const items: Buffer[] = [];
  let count = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    count += chunk.length;
    if (count > maxBytes) throw new RangeError();
    items.push(chunk);
  }
  return JSON.parse(Buffer.concat(items).toString('utf8')) as unknown;
}
type Turn = {role:'user'|'assistant';content:string};
function messages(raw: unknown): Turn[] | null {
  if (!raw || typeof raw !== 'object' || !('messages' in raw) || Object.keys(raw).length !== 1 || !Array.isArray(raw.messages) || raw.messages.length<1 || raw.messages.length>9 || raw.messages.length%2!==1) return null;
  const result: Turn[] = [];
  for (const [i,t] of raw.messages.entries()) {
    const role = i%2===0?'user':'assistant';
    if (!t || typeof t !== 'object' || t.role!==role || typeof t.content!=='string' || Object.keys(t).length!==2) return null;
    const content=t.content.trim();
    if (!content || content.length>(role==='user'?1000:1200)) return null;
    result.push({role,content});
  }
  return result;
}
async function extract(upstream: Response) {
  if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.includes('application/json')) throw new Error();
  const reader=upstream.body.getReader();
  const decoder=new TextDecoder();
  let size=0, body='';
  try {
    for (;;) {
      const part=await reader.read();
      if (part.done) break;
      size+=part.value.byteLength;
      if (size>maxBytes) throw new RangeError();
      body+=decoder.decode(part.value,{stream:true});
    }
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
  const content=JSON.parse(body+decoder.decode())?.choices?.[0]?.message?.content;
  if (typeof content!=='string' || !content.trim()) throw new Error();
  let result: {reply?:unknown;mood?:unknown};
  try { result=JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi,'')); }
  catch { result={reply:content}; }
  if (typeof result?.reply!=='string' || !result.reply.trim()) throw new Error();
  return {reply:result.reply.trim().slice(0,1200),mood:typeof result.mood==='string'&&moods.has(result.mood)?result.mood:'neutral'};
}

// Local preview only. Production must use the shared gateway's authentication and quotas.
export function avatarChatPreview(): Plugin {
  return {name:'pingx-avatar-chat-preview', apply:'serve', configureServer(server) {
    const model=process.env.AVATAR_CHAT_MODEL?.trim();
    const key=process.env.AVATAR_CHAT_API_KEY;
    let endpoint: URL|null=null;
    try {
      const base=new URL(process.env.AVATAR_CHAT_BASE_URL || '');
      const local=hosts.test(base.host);
      if (!base.username && !base.password && !base.search && !base.hash && (base.protocol==='https:' || (local && base.protocol==='http:'))) {
        base.pathname=base.pathname.replace(/\/$/,'')+'/chat/completions';
        endpoint=base;
      }
    } catch { /* Configure explicitly; no default paid upstream. */ }
    let busy=false;
    server.middlewares.use((req,res,next)=>{
      if (req.url?.split('?')[0]!==route) return next();
      void (async()=>{
        const host=req.headers.host??'';
        if (!loopback.has(req.socket.remoteAddress??'') || !hosts.test(host) || (req.headers.origin && req.headers.origin!==`http://${host}`) || req.headers['sec-fetch-site']==='cross-site') return json(res,403,{code:'forbidden'});
        if (req.method==='GET') return json(res,200,{available:Boolean(endpoint&&model)});
        if (req.method!=='POST') return json(res,405,{code:'method'});
        if (!endpoint || !model) return json(res,503,{code:'not_configured'});
        if (req.headers.origin!==`http://${host}`) return json(res,403,{code:'forbidden'});
        if (req.headers['content-type']?.split(';')[0]!=='application/json') return json(res,415,{code:'content_type'});
        if (Number(req.headers['content-length'])>maxBytes) return json(res,413,{code:'too_large'});
        if (busy) return json(res,429,{code:'busy'});
        busy=true;
        const cancel=new AbortController();
        const stop=()=>cancel.abort();
        res.once('close',stop);
        const timer=setTimeout(()=>{cancel.abort();json(res,504,{code:'timeout'});},25000);
        try {
          let turns: Turn[]|null;
          try { turns=messages(await read(req)); }
          catch (error){return json(res,error instanceof RangeError?413:422,{code:'invalid'});}
          if (!turns) return json(res,422,{code:'invalid'});
          const response=await fetch(endpoint,{
            method:'POST', redirect:'error', signal:cancel.signal,
            headers:{'Content-Type':'application/json',...(key?{Authorization:`Bearer ${key}`}:{})},
            body:JSON.stringify({model,messages:[{role:'system',content:persona},...turns],max_tokens:416,stream:false})
          });
          if (response.status===429 || response.status===402) {await response.body?.cancel();return json(res,response.status,{code:response.status===429?'busy':'quota'});}
          const result=await extract(response);
          json(res,200,result);
        } catch { json(res,502,{code:'upstream'}); }
        finally { clearTimeout(timer);res.off('close',stop);busy=false; }
      })();
    });
  }};
}
