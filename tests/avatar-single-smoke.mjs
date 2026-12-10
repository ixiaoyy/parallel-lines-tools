import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const out=process.env.AVATAR_PROOFS || 'test-results/avatar-single';
const extra=process.argv[2];
const external=process.env.AVATAR_STUDIO_BASE_URL;
await fs.mkdir(out,{recursive:true});
const app=external?null:await createServer({server:{host:'127.0.0.1',port:0,strictPort:true},clearScreen:false});
let browser;
try {
  await app?.listen();
  const base=external?new URL(external).origin:'http://127.0.0.1:'+app.httpServer.address().port;
  const route=base+'/ai-creative/avatar-studio';
  const stats=[];
  const unexpected=[];
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1050},locale:'zh-CN',acceptDownloads:true,reducedMotion:'reduce'});
  page.on('pageerror',error=>unexpected.push(error.message));
  page.on('console',message=>{if(message.type()==='error'||message.text().startsWith('avatar_portrait_'))console.log(message.text());});
  page.on('response',response=>{if(response.status()>=400)console.log(response.status(),response.url());});
  page.on('requestfailed',request=>console.log(request.failure()?.errorText,request.url()));
  async function monitor(target) {
    await target.route('**/*',request=>{
      const pending=request.request();
      const url=pending.url(), method=pending.method();
      // 生产已启用首屏统计。仅替换这个既有脚本的 GET，不提交测试浏览量，也不放行任何上传。
      if(method==='GET' && url==='https://pingxingxian.space/traffic-collector.v1.js'){
        return request.fulfill({contentType:'application/javascript',body:''});
      }
      if(!url.startsWith(base+'/')||method!=='GET'){
        unexpected.push(method+' '+url);
        return request.abort();
      }
      return request.continue();
    });
  }
  await monitor(page);
  await page.goto(route,{waitUntil:'domcontentloaded'});
  const live=page.getByText('LIVE / IKI',{exact:true});
  await live.waitFor({timeout:60_000});
  await page.getByRole('button',{name:'重置姿势'}).click();
  const [flat]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'记录效果 · PNG'}).click()]);
  const fixture=path.join(out,'xiaonuan-flat.png');
  await flat.saveAs(fixture); // 真正传入的是合成后的单张位图，不传入贴图、坐标或 Iki 模型。
  const canvas=page.getByLabel('数字人预览画布',{exact:true});
  const select=page.getByLabel('选择一张立绘',{exact:true});
  const failure=page.getByRole('region',{name:'单图生成角色'}).getByRole('alert');
  const generated=page.getByText('角色已生成。可以试试眨眼和张嘴。',{exact:true});
  const make=async (file, key)=>{
    const since=performance.now();
    await select.setInputFiles(file);
    await page.waitForFunction(()=>!document.querySelector('.av-single-pick input').disabled,{},{timeout:40_000});
    if(await failure.count())throw Error(key+': '+await failure.innerText());
    await generated.waitFor({timeout:10_000});
    await page.getByRole('button',{name:'预览眨眼'}).waitFor({timeout:10_000});
    await live.waitFor({timeout:10_000});
    const ms=Math.round(performance.now()-since);
    const reset=page.getByRole('button',{name:'重置姿势'});
    await reset.click();
    const rest=await canvas.screenshot({path:path.join(out,key+'-rest.png')});

    for(const [caption, slider, value, image] of [
      ['预览眨眼','左眼开合','0','blink'],
      ['预览张嘴','嘴巴开合','1','mouth']
    ]){
      const clicked=await page.getByRole('button',{name:caption}).elementHandle();
      const frames=await clicked.evaluate(button=>new Promise(resolve=>{
        const scene=document.querySelector('.av-canvas');
        let frames=new Set();
        const start=performance.now();
        button.click();
        const sample=()=>{
          frames.add(scene.toDataURL('image/png'));
          if(performance.now()-start<1000)requestAnimationFrame(sample);
          else resolve(frames.size);
        };
        requestAnimationFrame(sample);
      }));
      assert.ok(frames>1,key+': '+image+' preview did not animate');
      await reset.click();
      await page.getByRole('slider',{name:slider,exact:true}).fill(value);
      if(image==='blink')await page.getByRole('slider',{name:'右眼开合',exact:true}).fill('0');
      const moved=await canvas.screenshot({path:path.join(out,key+'-'+image+'.png')});
      assert.ok(!rest.equals(moved),key+': '+image+' pixels did not change');
    }
    await reset.click();
    await page.getByRole('button',{name:'预览眨眼'}).click();
    const mouth=page.getByRole('slider',{name:'嘴巴开合',exact:true});
    await mouth.fill('0.25');
    await mouth.fill('0');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
    const interrupted=await canvas.screenshot();
    assert.ok(rest.equals(interrupted),key+': interrupted blink left an eye closed');
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出 .iki'}).click()]);
    const model=JSON.parse(await fs.readFile(await download.path(),'utf8'));
    assert.equal(model.generator.tool,'pingx-single-portrait@0.1');
    assert.equal(model.parts.length,4);
    assert.ok(model.parts.slice(1).every(part=>part.bindings.length===1));
    stats.push({input:key,ms,width:model.canvas.width,height:model.canvas.height});
  };
  await make(fixture,'xiaonuan');
  if(extra)await make(extra,'portrait');
  await page.screenshot({path:path.join(out,'desktop.png')});

  const invalid=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=420;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#235e7b';ctx.fillRect(0,0,420,420);
    return canvas.toDataURL().split(',')[1];
  });
  await select.setInputFiles({name:'no-person.png',mimeType:'image/png',buffer:Buffer.from(invalid,'base64')});
  await failure.filter({hasText:'没有找到一张清楚的正脸'}).waitFor({timeout:40_000});
  await page.getByRole('button',{name:'预览张嘴'}).waitFor();
  const mobile=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});
  await monitor(mobile);
  await mobile.goto(route,{waitUntil:'domcontentloaded'});
  const mobileFile=mobile.getByLabel('选择一张立绘',{exact:true});
  await mobileFile.setInputFiles(extra||fixture);
  await mobile.getByText('角色已生成。可以试试眨眼和张嘴。',{exact:true}).waitFor({timeout:40_000});
  await mobile.getByRole('button',{name:'预览张嘴'}).waitFor({timeout:10_000});
  await mobile.getByText('LIVE / IKI',{exact:true}).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  await mobile.screenshot({path:path.join(out,'mobile.png')});
  assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({stats,out}));
} finally { await browser?.close(); await app?.close(); }
