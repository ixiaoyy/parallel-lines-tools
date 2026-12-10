import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';
import { createServer as createVite } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';

const received=[];
let rejectNext=false;
const upstream=createServer(async(req,res)=>{
  assert.equal(req.url,'/v1/chat/completions');
  assert.equal(req.headers.authorization,'Bearer preview-only-test-secret');
  let input='';
  for await(const chunk of req)input+=chunk;
  const packet=JSON.parse(input);received.push(packet);
  if(rejectNext){rejectNext=false;res.writeHead(429);res.end();return;}
  const id=received.length;
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({reply:id===1?'今天先把肩膀放下来，实验室的下班铃已经响了。':'你刚才说开了三场会，第四场就叫「散会」。',mood:'smile'})}}]}));
});
upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
process.env.AVATAR_CHAT_BASE_URL='http://127.0.0.1:'+upstream.address().port+'/v1';
process.env.AVATAR_CHAT_MODEL='test-fixture';
process.env.AVATAR_CHAT_API_KEY='preview-only-test-secret';
let app,browser;
try{
  app=await createVite({server:{host:'127.0.0.1',port:4401,strictPort:true},clearScreen:false});
  await app.listen();
  const base='http://127.0.0.1:4401';
  const post=(origin,body)=>fetch(base+'/api/avatar/chat',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post('https://unrelated.invalid',{messages:[{role:'user',content:'blocked'}]})).status,403);
  assert.equal((await post(base,{messages:[{role:'system',content:'blocked'}]})).status,422);
  assert.equal(received.length,0);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:980},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.avatarSpeechFixture={started:false,cancelled:false};
    const voice={lang:'zh-CN',name:'Local test voice',localService:true};
    // 不依赖评审机安装中文语音；仍从界面触发本机语音选择、播放和停止。
    Object.defineProperty(window,'speechSynthesis',{value:{
      getVoices:()=>[voice],
      addEventListener:()=>{},removeEventListener:()=>{},
      speak:item=>{window.avatarSpeechFixture.started=true;item.onstart?.();},
      cancel:()=>{window.avatarSpeechFixture.cancelled=true;}
    }});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text;}}});
  });
  await page.goto(base+'/ai-creative/avatar-studio');
  await page.getByText('LIVE / IKI',{exact:true}).waitFor({timeout:60000});
  const model=JSON.parse(await fs.readFile(new URL('../src/features/avatarStudio/xiaonuan.iki',import.meta.url),'utf8'));
  for(const id of ['lip_upper','lip_lower','mouth_inner'])assert.ok(model.parts.some(part=>part.id===id),id);
  const stage=page.getByTestId('avatar-stage');
  const out=process.env.AVATAR_PROOFS||'test-results/avatar-chat';
  await fs.mkdir(out,{recursive:true});
  await page.getByRole('button',{name:'和小暖聊聊',exact:true}).click();
  const input=page.getByRole('textbox',{name:'想对小暖说什么'});
  const send=page.getByRole('button',{name:'发送',exact:true});
  const before=await stage.screenshot({path:path.join(out,'xiaonuan-chat-neutral.png')});
  await input.fill('今天开了三场会');await send.click();
  await page.getByText(/实验室的下班铃/).waitFor();
  await input.fill('那再来一句');await input.press('Enter');
  await page.getByText(/第四场就叫/).waitFor();
  assert.deepEqual(received[1].messages.map(x=>x.role),['system','user','assistant','user']);
  assert.equal(received[1].messages[1].content,'今天开了三场会');
  assert.match(received[1].messages[0].content,/gently witty/);
  await page.waitForTimeout(160);
  const after=await stage.screenshot({path:path.join(out,'xiaonuan-chat-expression.png')});
  assert.ok(!before.equals(after),'Fixture smile did not change the rendered avatar');
  await page.getByRole('button',{name:'本机朗读',exact:true}).click();
  await page.getByRole('button',{name:'停止朗读',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.avatarSpeechFixture.started),true);
  await page.waitForTimeout(100);
  assert.ok(!after.equals(await stage.screenshot()),'Local speech did not drive the rendered mouth');
  await page.getByRole('button',{name:'停止朗读',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.avatarSpeechFixture.cancelled),true);
  await page.screenshot({path:path.join(out,'xiaonuan-chat-fixture.png')});
  rejectNext=true;
  await input.fill('要保留这条');await send.click();
  await page.getByText(/模型正忙/).waitFor();
  assert.equal(await input.inputValue(),'要保留这条');
  await page.getByRole('button',{name:'回到编辑'}).click();
  assert.equal(await page.getByRole('slider',{name:/转头/}).inputValue(),'0');
  assert.equal(await page.getByRole('slider',{name:/歪头/}).inputValue(),'0');
  assert.equal(await page.getByRole('slider',{name:/嘴巴开合/}).inputValue(),'0');
  await page.getByRole('button',{name:'和小暖聊聊',exact:true}).click();
  await page.getByRole('log').waitFor();
  assert.equal(await page.getByText(/实验室的下班铃/).count(),0);
  const mobile=await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  await mobile.goto(base+'/ai-creative/avatar-studio');
  await mobile.getByRole('button',{name:'和小暖聊聊',exact:true}).click({timeout:60000});
  await mobile.getByRole('log').waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log('Avatar chat: two turns, origin guard, role guard, retry draft, clear and mobile passed (fixture; no paid upstream).');
} finally {await browser?.close();await app?.close();upstream.closeAllConnections();await new Promise(resolve=>upstream.close(resolve));}
