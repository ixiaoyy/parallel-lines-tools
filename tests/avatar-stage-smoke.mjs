import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { GifReader } from 'omggif';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
const external=process.env.AVATAR_STUDIO_BASE_URL;
const out=process.env.AVATAR_PROOFS||'test-results/avatar-stage';
await fs.mkdir(out,{recursive:true});
const app=external?null:await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
let browser;
try{
  await app?.listen();
  const base=new URL(external||'http://127.0.0.1:'+app.httpServer.address().port);
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true,args:[
    '--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'
  ]});
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',acceptDownloads:true,reducedMotion:'reduce'});
  await page.context().grantPermissions(['microphone']);
  await page.addInitScript(()=>{
    const read=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.avatarAudioTracks=[];
    navigator.mediaDevices.getUserMedia=async options=>{
      const stream=await read(options);window.avatarAudioTracks.push(...stream.getAudioTracks());return stream;
    };
  });
  const errors=[],outside=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{const url=new URL(request.url());if(['http:','https:'].includes(url.protocol)&&(url.origin!==base.origin||request.method()!=='GET'))outside.push(request.url());});
  const url=new URL('/ai-creative/avatar-studio',base).href;
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const live=page.getByText('LIVE / IKI',{exact:true});
  await live.waitFor({timeout:60000});
  const canvas=page.getByLabel('数字人预览画布',{exact:true});
  const pixels=()=>canvas.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>resolve(node.toDataURL()))));
  const button=name=>page.getByRole('button',{name,exact:true});
  async function download(name,filename){
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:16000}),button(name).click()]);
    if(filename)await file.saveAs(path.join(out,filename));
    return fs.readFile(await file.path());
  }
  const original=await download('记录效果 · PNG','portrait-input.png');
  const stage=page.getByTestId('avatar-stage');
  await page.getByText('舞台工具',{exact:true}).click();
  const background=page.getByLabel('舞台背景',{exact:true});
  await background.selectOption('green');
  await expect(stage).toHaveCSS('background-color','rgb(0, 255, 0)');
  await page.getByLabel('显示形变网格',{exact:true}).check();
  await page.waitForFunction(()=>{
    const mesh=document.querySelector('.av-mesh');
    return mesh?.getContext('2d').getImageData(0,0,mesh.width,mesh.height).data.some((value,i)=>i%4===3&&value>0);
  });
  await page.screenshot({path:path.join(out,'stage-green-mesh.png')});
  await page.getByLabel('显示形变网格',{exact:true}).uncheck();
  const baseline=await pixels();
  await button('点头').click();
  await page.waitForTimeout(260);
  assert.ok(await pixels()!==baseline,'The nod button did not change the rendered avatar');
  await page.waitForTimeout(820);
  assert.ok(await pixels()===baseline,'The temporary nod did not return to the base pose');
  await button('微风').click();
  await page.waitForTimeout(360);
  assert.ok(await pixels()!==baseline,'Breeze did not move hair with idle turned off');
  await expect.poll(async()=>await pixels()===baseline,{timeout:3500}).toBe(true);
  await page.getByLabel('指针头身联动',{exact:true}).check();
  const bounds=await canvas.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.12,bounds.y+bounds.height*.5);
  await page.waitForTimeout(260);
  assert.ok(await pixels()!==baseline,'Pointer steering did not change the rendered avatar with gaze off');
  const draft=JSON.parse((await download('导出 .iki')).toString());
  assert.equal(draft.parameters.find(p=>p.id==='ParamAngleX').default,0,'Pointer steering leaked into export');
  await page.getByLabel('指针头身联动',{exact:true}).uncheck();
  await button('麦克风驱动口型').click();
  await expect(button('关闭麦克风')).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>await pixels()!==baseline).toBe(true);
  await button('关闭麦克风').click();
  assert.deepEqual(await page.evaluate(()=>window.avatarAudioTracks.map(track=>track.readyState)),['ended']);
  await expect.poll(async()=>await pixels()===baseline,{timeout:3500}).toBe(true);

  async function inspectVideo(webm){
    assert.equal(webm.readUInt32BE(0),0x1a45dfa3);
    return page.evaluate(async encoded=>{
    const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
    const source=URL.createObjectURL(new Blob([bytes],{type:'video/webm'}));
    const element=document.createElement('video');
    element.src=source;element.muted=true;element.hidden=true;document.body.append(element);
    try{
      await element.play();
      await new Promise((resolve,reject)=>{
        const limit=setTimeout(()=>reject(Error('No decoded video frame')),4000);
        const check=()=>{if(element.currentTime>=.3){clearTimeout(limit);element.removeEventListener('timeupdate',check);resolve();}};
        element.addEventListener('timeupdate',check);
      });
      const frame=document.createElement('canvas');frame.width=element.videoWidth;frame.height=element.videoHeight;
      const ctx=frame.getContext('2d');ctx.drawImage(element,0,0);
      const corner=Array.from(ctx.getImageData(0,0,1,1).data);
      const center=Array.from(ctx.getImageData(frame.width>>1,frame.height>>1,1,1).data);
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Recorded video did not finish')),6500);
        element.addEventListener('ended',()=>{clearTimeout(timer);resolve();},{once:true});
      });
      return {width:element.videoWidth,height:element.videoHeight,seconds:element.currentTime,corner,center};
    }finally{element.pause();element.remove();URL.revokeObjectURL(source);}
    },webm.toString('base64'));
  }
  const video=await inspectVideo(await download('录制 WebM','avatar.webm'));
  assert.ok(video.width>100&&video.height<=720&&video.seconds>=2.8&&video.seconds<=3.35,JSON.stringify(video));
  assert.ok(video.corner[1]>220&&video.corner[0]<30,JSON.stringify(video));
  await background.selectOption('clear');
  await expect(stage).toHaveAttribute('data-background','clear');
  const transparent=await inspectVideo(await download('录制 WebM','avatar-transparent.webm'));
  assert.ok(transparent.corner[3]<20&&transparent.center[3]>230,JSON.stringify(transparent));
  const gif=new GifReader(await download('录制 GIF','avatar.gif'));
  assert.equal(gif.numFrames(),30);
  assert.equal(gif.loopCount(),0);
  const frame=gif.frameInfo(0);
  assert.equal(frame.transparent_index,0);
  assert.equal(frame.delay,10);
  const decoded=new Uint8Array(gif.width*gif.height*4);
  gif.decodeAndBlitFrameRGBA(0,decoded);
  assert.equal(decoded[3],0);
  assert.ok(decoded.some((value,i)=>i%4===3&&value===255));

  await page.getByText('舞台工具',{exact:true}).click();
  await page.getByLabel('选择一张立绘',{exact:true}).setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:original});
  await page.getByText(/^角色已生成。/).waitFor({timeout:45000});
  await live.waitFor();
  await button('手动微调五官').click();
  const dialog=page.getByRole('dialog',{name:'手动微调五官'});
  await expect(dialog).toBeVisible();
  const geometry=await dialog.locator('.av-landmark-preview').evaluate(svg=>({
    width:svg.viewBox.baseVal.width,height:svg.viewBox.baseVal.height,
    points:Array.from(svg.querySelectorAll('g')).map(group=>{
      const matrix=group.transform.baseVal.getItem(0).matrix;return {x:matrix.e,y:matrix.f};
    })
  }));
  const marker=dialog.getByRole('slider',{name:'画面左眼 · X'});
  const old=Number(await marker.inputValue());
  await marker.fill('5');
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await marker.fill(String(old));
  await marker.press('ArrowRight');
  await expect(marker).toHaveValue(String(old+1));
  await page.screenshot({path:path.join(out,'portrait-points.png')});
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog).toBeHidden();
  await live.waitFor();
  await page.getByText('舞台工具',{exact:true}).click();
  const automatic=page.getByLabel('自动眨眼与微动',{exact:true});
  await expect(automatic).not.toBeChecked();
  const still=await pixels();
  await automatic.check();
  await expect.poll(async()=>await pixels()!==still).toBe(true);
  await automatic.uncheck();
  await page.getByText('舞台工具',{exact:true}).click();

  // 使用倾斜的同一份真实立绘，识别拒绝后用变换后的眼睛和嘴坐标走手动恢复路径。
  const angle=.27;
  const rotated=await page.evaluate(async ({data,angle})=>{
    const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
    const result=document.createElement('canvas');result.width=image.width;result.height=image.height;
    const ctx=result.getContext('2d');ctx.translate(image.width/2,image.height/2);ctx.rotate(angle);
    ctx.drawImage(image,-image.width/2,-image.height/2);return result.toDataURL().split(',')[1];
  },{data:original.toString('base64'),angle});
  const choosePicture=page.getByLabel('选择一张立绘',{exact:true});
  await choosePicture.setInputFiles({name:'tilted.png',mimeType:'image/png',buffer:Buffer.from(rotated,'base64')});
  const rejection=page.getByRole('region',{name:'单图生成角色'}).getByRole('alert');
  await rejection.waitFor({timeout:40000});
  await expect(live).toBeVisible();
  await button('手动微调五官').click();
  const x0=geometry.width/2,y0=geometry.height/2;
  for(const [index,part] of ['画面左眼','画面右眼','嘴'].entries()){
    const {x,y}=geometry.points[index];
    const newX=Math.round(x0+Math.cos(angle)*(x-x0)-Math.sin(angle)*(y-y0));
    const newY=Math.round(y0+Math.sin(angle)*(x-x0)+Math.cos(angle)*(y-y0));
    await dialog.getByRole('button',{name:(index+1)+'. '+part,exact:true}).click();
    await dialog.getByRole('slider',{name:part+' · X',exact:true}).fill(String(newX));
    await dialog.getByRole('slider',{name:part+' · Y',exact:true}).fill(String(newY));
  }
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog).toBeHidden();
  await page.getByText(/当前图片暂不支持转头/).waitFor();
  await expect(page.getByRole('button',{name:'预览眨眼',exact:true})).toBeVisible();

  const mobile=await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await mobile.goto(url,{waitUntil:'domcontentloaded'});
  await mobile.getByText('LIVE / IKI',{exact:true}).waitFor();
  await mobile.getByText('舞台工具',{exact:true}).tap();
  await expect(mobile.getByRole('button',{name:'录制 WebM',exact:true})).toBeVisible();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await mobile.screenshot({path:path.join(out,'stage-mobile.png')});
  await mobile.getByLabel('指针头身联动',{exact:true}).tap();
  await mobile.getByText('舞台工具',{exact:true}).tap();
  const mobileCanvas=mobile.getByLabel('数字人预览画布',{exact:true});
  const mobileFrame=()=>mobileCanvas.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>resolve(node.toDataURL()))));
  const rest=await mobileFrame();
  const area=await mobileCanvas.boundingBox();
  const x=Math.round(area.x+area.width/2),y=Math.round(area.y+area.height/2);
  const cdp=await mobile.context().newCDPSession(mobile);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-65,y}]});
  await expect.poll(async()=>await mobileFrame()!==rest,{timeout:2500}).toBe(true);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(async()=>await mobileFrame()===rest,{timeout:3500}).toBe(true);
  await cdp.detach();
  assert.deepEqual(outside,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({video,transparent,gif:{width:gif.width,height:gif.height,frames:gif.numFrames()},out}));
}finally{await browser?.close();await app?.close();}
