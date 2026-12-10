import { useEffect, useState, useRef, type FormEvent } from 'react';
import './chat.css';

export type ChatMood = 'neutral'|'smile'|'thoughtful'|'surprised';
type Message = {role:'user'|'assistant';content:string};
const url='/api/avatar/chat';
const moods=new Set<ChatMood>(['neutral','smile','thoughtful','surprised']);
export default function AvatarChat({zh,onMood,onSpeaking}:{zh:boolean;onMood(mood:ChatMood):void;onSpeaking(active:boolean):void}) {
  const l=(a:string,b:string)=>zh?a:b;
  const [available,setAvailable]=useState<boolean|null>(null);
  const [turns,setTurns]=useState<Message[]>([]);
  const [draft,setDraft]=useState('');
  const [pending,setPending]=useState(false);
  const [issue,setIssue]=useState('');
  const [reading,setReading]=useState(false);
  const [voice,setVoice]=useState<SpeechSynthesisVoice|null>(null);
  const utterance=useRef<SpeechSynthesisUtterance|null>(null);
  const reportSpeech=useRef(onSpeaking);
  reportSpeech.current=onSpeaking;
  const request=useRef<AbortController|null>(null);
  const last=useRef<HTMLDivElement|null>(null);
  useEffect(()=>{
    const current=new AbortController();
    fetch(url,{signal:current.signal,cache:'no-store'}).then(r=>r.ok?r.json():null)
      .then(v=>setAvailable(v?.available===true)).catch(()=>{if(!current.signal.aborted)setAvailable(false);});
    return()=>{current.abort();request.current?.abort();};
  },[]);
  useEffect(()=>{const node=last.current;if(node)node.scrollTop=node.scrollHeight;},[turns,pending]);
  useEffect(()=>{
    const speech=window.speechSynthesis;
    if(!speech)return;
    const chooseVoice=()=>setVoice(speech.getVoices().find(candidate=>candidate.localService&&
      candidate.lang.toLowerCase().startsWith(zh?'zh':'en'))??null);
    chooseVoice();speech.addEventListener('voiceschanged',chooseVoice);
    return()=>{speech.removeEventListener('voiceschanged',chooseVoice);stopSpeech();};
  },[zh]);
  /** 只用浏览器标记为本机的语音；切换或退出聊天即停止口型。 */
  function stopSpeech(){
    if(!utterance.current)return;
    utterance.current=null;window.speechSynthesis.cancel();
    reportSpeech.current(false);setReading(false);
  }
  function speak(text:string){
    if(reading){stopSpeech();return;}
    if(!voice)return;
    const item=new SpeechSynthesisUtterance(text);
    item.voice=voice;item.lang=voice.lang;
    utterance.current=item;
    item.onstart=()=>{if(utterance.current===item)reportSpeech.current(true);};
    const end=()=>{if(utterance.current===item){utterance.current=null;reportSpeech.current(false);setReading(false);}};
    item.onend=end;
    item.onerror=()=>{if(utterance.current===item)setIssue(l('本机语音无法播报。','Local speech could not play.'));end();};
    setReading(true);window.speechSynthesis.speak(item);
  }
  async function send(event:FormEvent) {
    event.preventDefault();
    const content=draft.trim();
    if (!available||!content||request.current) return;
    stopSpeech();
    const user:Message={role:'user',content};
    const context=[...turns.slice(-8),user];
    const control=new AbortController();
    request.current=control;
    setTurns(context);setDraft('');setIssue('');setPending(true);onMood('thoughtful');
    try {
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:control.signal,body:JSON.stringify({messages:context})});
      if (!res.ok) throw new Error(String(res.status));
      const obj=await res.json();
      if (typeof obj.reply!=='string'||!obj.reply.trim()) throw new Error('empty');
      if (control.signal.aborted) return;
      setTurns([...context,{role:'assistant',content:obj.reply}]);
      onMood(moods.has(obj.mood)?obj.mood:'neutral');
    } catch(error) {
      if (control.signal.aborted) return;
      setTurns(context.slice(0,-1));setDraft(content);onMood('neutral');
      const code=error instanceof Error?error.message:'';
      setIssue(code==='429'?l('模型正忙，稍后可手动发送。','The model is busy. Try again in a moment.'):code==='402'?l('模型额度不足。','Model quota is unavailable.'):l('这次没收到回复，原消息已保留。','No reply this time. Your draft was kept.'));
    } finally {if(request.current===control){request.current=null;setPending(false);}}
  }
  function stop() {
    const active=request.current;
    if (!active) return;
    active.abort();request.current=null;setPending(false);onMood('neutral');
    setDraft(turns.at(-1)?.content??'');setTurns(turns.slice(0,-1));setIssue(l('已停止。','Stopped.'));
  }
  return <section className="av-chat" aria-label={l('小暖聊天区','Chat with Xiaonuan')}>
    <div className="av-chat-head"><div><h2>{l('和小暖聊聊','Chat with Xiaonuan')}</h2><small>{l('AI 角色 · 温暖里带点幽默','AI character · warm with a little wit')}</small></div>
      <button type="button" disabled={pending||(!turns.length&&!draft)} onClick={()=>{stopSpeech();setTurns([]);setDraft('');setIssue('');onMood('neutral');}}>{l('清空','Clear')}</button></div>
    <div className="av-chat-log" role="log" aria-label={l('聊天消息','Chat messages')} ref={last}>
      {turns.length===0&&<div className="av-chat-bubble">{l('今天过得怎么样？想吐槽也行，我不收工位租金。','How was your day? Feel free to vent. I don’t charge desk rent.')}</div>}
      {turns.map((m,i)=><div key={i} className={'av-chat-bubble '+m.role}><span className="av-chat-speaker">{m.role==='user'?l('你','You'):l('小暖','Xiaonuan')}</span>{m.content}</div>)}
      {pending&&<div className="av-chat-bubble" role="status">{l('小暖在想怎么接这句话…','Xiaonuan is thinking…')}</div>}
    </div>
    {available!==true&&<p className="av-chat-note" role="status">{available===null?l('正在检查聊天服务…','Checking chat availability…'):l('当前预览未接通模型，暂不能发送。','This preview has no model connected yet.')}</p>}
    {!!issue&&<p className="av-chat-note" role="status">{issue}</p>}
    {turns.at(-1)?.role==='assistant'&&<button type="button" disabled={!voice} onClick={()=>speak(turns.at(-1)!.content)}>
      {reading?l('停止朗读','Stop reading'):voice?l('本机朗读','Read aloud locally'):l('没有可用的本机语音','No local voice available')}
    </button>}
    <form onSubmit={send}><textarea aria-label={l('想对小暖说什么','Message for Xiaonuan')} value={draft} maxLength={1000} rows={2} disabled={available!==true||pending} placeholder={l('说说今天碰到的事…','Tell me something about today…')} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();e.currentTarget.form?.requestSubmit();}}}/>
      {pending?<button type="button" onClick={stop}>{l('停止','Stop')}</button>:<button className="av-primary" disabled={!available||!draft.trim()} type="submit">{l('发送','Send')}</button>}</form>
    <small>{l('发送会把最近几轮交给已配置的模型；刷新清空，不保存在浏览器。','Sending shares recent turns with the configured model. Refreshing clears the chat; it is not saved in your browser.')}</small>
  </section>;
}
