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
  // 在两种视口记录模拟麦克风的轨道，验证关闭控件确实释放了设备。
  async function watchMicrophone(tab){
    await tab.context().grantPermissions(['microphone']);
    await tab.addInitScript(()=>{
      const read=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.avatarAudioTracks=[];
      navigator.mediaDevices.getUserMedia=async options=>{
        const stream=await read(options);window.avatarAudioTracks.push(...stream.getAudioTracks());return stream;
      };
    });
  }
  await watchMicrophone(page);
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
  const desktopMenu=page.getByText('舞台工具',{exact:true});
  const desktopPanelOpen=page.locator('.av-stage-tools[open]');
  const desktopSession=page.getByRole('group',{name:'使用中的舞台工具'});
  async function download(name,filename){
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:16000}),(async()=>{
      await button(name).click();
      if(name.startsWith('录制 ')){
        await expect(desktopPanelOpen).toHaveCount(0);
        await expect(desktopMenu).toBeFocused();
        await expect(desktopSession.getByText('录制中',{exact:true})).toBeVisible();
        await expect(desktopSession.getByRole('button',{name:'取消录制',exact:true})).toBeVisible();
        if(filename==='avatar.webm')await page.screenshot({path:path.join(out,'stage-desktop-recording.png')});
      }
    })()]);
    if(filename)await file.saveAs(path.join(out,filename));
    return fs.readFile(await file.path());
  }
  await expect(page.locator('.av-stage-actions')).toBeInViewport({ratio:1});
  await expect(page.locator('.av-save')).toBeInViewport({ratio:1});
  await page.screenshot({path:path.join(out,'stage-desktop.png')});
  const original=await download('记录效果 · PNG','portrait-input.png');
  const stage=page.getByTestId('avatar-stage');
  await desktopMenu.press('Enter');
  const desktopStage=await stage.boundingBox(),desktopPanel=await page.locator('.av-stage-tools[open]>div').boundingBox();
  assert.ok(desktopPanel&&desktopPanel.y>=desktopStage.y&&desktopPanel.x+desktopPanel.width<=desktopStage.x+desktopStage.width+1
    &&desktopPanel.y+desktopPanel.height<=desktopStage.y+desktopStage.height+1,'Desktop tools must stay inside the stage');
  const background=page.getByLabel('舞台背景',{exact:true});
  await background.press('Escape');
  await expect(desktopPanelOpen).toHaveCount(0);
  await expect(desktopMenu).toBeFocused();
  await desktopMenu.press('Enter');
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
  // 正视的小暖先注视，再低头。先看到实际变化，才能判断之后是否回到基准姿势。
  await expect.poll(async()=>await pixels()!==baseline,{intervals:[60],timeout:3000}).toBe(true);
  await expect.poll(async()=>await pixels()===baseline,{intervals:[60],timeout:3000}).toBe(true);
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
  await desktopMenu.click();
  await background.selectOption('clear');
  await expect(stage).toHaveAttribute('data-background','clear');
  const transparent=await inspectVideo(await download('录制 WebM','avatar-transparent.webm'));
  assert.ok(transparent.corner[3]<20&&transparent.center[3]>230,JSON.stringify(transparent));

  await page.getByLabel('选择一张立绘',{exact:true}).setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:original});
  await page.getByText(/^角色已生成。/).waitFor({timeout:45000});
  await live.waitFor();
  await expect(page.locator('.av-save')).toBeInViewport({ratio:1});
  // 只监测打开弹窗；后续生成动作贴片仍可正常编码模型纹理。
  await page.evaluate(()=>{
    const prototype=HTMLCanvasElement.prototype, encode=prototype.toDataURL;
    let calls=0;
    prototype.toDataURL=function(...args){calls++;return encode.apply(this,args);};
    window.finishAvatarPreviewCheck=()=>{prototype.toDataURL=encode;return calls;};
  });
  await button('手动微调五官').click();
  const dialog=page.getByRole('dialog',{name:'手动微调五官'});
  await expect(dialog).toBeVisible();
  assert.equal(await page.evaluate(()=>window.finishAvatarPreviewCheck()),0,'Opening landmarks should not encode a PNG');
  async function checkLandmarkSurface(modal){
    const image=modal.locator('.av-landmark-frame canvas');
    const marks=modal.locator('.av-landmark-preview');
    await expect(image).toBeVisible();
    assert.deepEqual(await image.boundingBox(),await marks.boundingBox(),'The overlay and original image must share the same displayed bounds');
    assert.ok(await image.evaluate(canvas=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      .some((value,i)=>i%4===3&&value===255)),'The original image was not drawn into the preview canvas');
  }
  await checkLandmarkSurface(dialog);
  async function placeMarks(points){
    for(const [index,part] of ['画面左眼','画面右眼','嘴'].entries()){
      await dialog.getByRole('button',{name:(index+1)+'. '+part,exact:true}).click();
      await dialog.getByRole('slider',{name:part+' · X',exact:true}).fill(String(points[index].x));
      await dialog.getByRole('slider',{name:part+' · Y',exact:true}).fill(String(points[index].y));
    }
  }
  const geometry=await dialog.locator('.av-landmark-preview').evaluate(svg=>({
    width:svg.viewBox.baseVal.width,height:svg.viewBox.baseVal.height,
    points:Array.from(svg.querySelectorAll('g')).map(group=>{
      const matrix=group.transform.baseVal.getItem(0).matrix;return {x:matrix.e,y:matrix.f};
    })
  }));
  const marker=dialog.getByRole('slider',{name:'画面左眼 · X'});
  const old=Number(await marker.inputValue());
  // 让画面左眼越过右眼，直接触发眼序校验；靠边不一定是非法点位。
  await marker.fill(String(Math.ceil(geometry.points[1].x)));
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('请检查左右眼顺序，以及嘴是否在双眼下方。');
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
  await placeMarks(geometry.points.map(({x,y})=>({
    x:Math.round(x0+Math.cos(angle)*(x-x0)-Math.sin(angle)*(y-y0)),
    y:Math.round(y0+Math.sin(angle)*(x-x0)+Math.cos(angle)*(y-y0))
  })));
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog).toBeHidden();
  await page.getByText(/当前图片暂不支持转头/).waitFor();
  await expect(page.getByRole('button',{name:'预览眨眼',exact:true})).toBeVisible();

  // 两像素的嘴低于自动识别阈值；眼睛和衣领保留可精确检查的黑色、深蓝色像素。
  const dotted=await page.evaluate(()=>{
    const image=document.createElement('canvas');image.width=image.height=256;
    const ctx=image.getContext('2d');
    ctx.fillStyle='#000055';ctx.fillRect(71,184,114,50);
    ctx.fillStyle='#240000';ctx.fillRect(123,213,10,10);
    ctx.fillStyle='#e8c2a2';ctx.beginPath();ctx.ellipse(128,115,77,88,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#000000';
    for(const x of [97,159]){ctx.beginPath();ctx.ellipse(x,100,8,12,0,0,Math.PI*2);ctx.fill();}
    ctx.fillRect(127,151,2,2);
    return image.toDataURL().split(',')[1];
  });
  await choosePicture.setInputFiles({name:'point-mouth.png',mimeType:'image/png',buffer:Buffer.from(dotted,'base64')});
  await rejection.waitFor({timeout:40000});
  await button('手动微调五官').click();
  await placeMarks([{x:97,y:100},{x:159,y:100},{x:128,y:152}]);
  const previous=await pixels();
  // 模拟一次读取当前原图失败，验证合法标点不会被报成位置有误，并且可以直接重试。
  await page.evaluate(()=>{
    const prototype=CanvasRenderingContext2D.prototype, read=prototype.getImageData;
    prototype.getImageData=function(...args){
      if(this.canvas.width===256&&this.canvas.height===256&&args[2]===256&&args[3]===256){
        prototype.getImageData=read;
        throw new Error('Test: could not read the source image');
      }
      return read.apply(this,args);
    };
  });
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('未能应用标点，当前角色未更改。请重试。');
  assert.equal(await pixels(),previous,'A failed correction replaced the current avatar');
  await page.screenshot({path:path.join(out,'point-mouth-landmarks.png')});
  await dialog.getByRole('button',{name:'应用标点'}).click();
  await expect(dialog).toBeHidden();
  const previewMouth=button('预览张嘴');
  await expect(previewMouth).toBeEnabled();
  const closed=await pixels();
  await previewMouth.click();
  await expect.poll(pixels).not.toBe(closed);

  await page.getByText('舞台工具',{exact:true}).click();
  const gif=new GifReader(await download('录制 GIF','avatar.gif'));
  assert.equal(gif.numFrames(),30);
  assert.equal(gif.loopCount(),0);
  const frame=gif.frameInfo(0);
  assert.equal(frame.transparent_index,0);
  assert.equal(frame.delay,10);
  const decoded=new Uint8Array(gif.width*gif.height*4);
  gif.decodeAndBlitFrameRGBA(0,decoded);
  assert.equal(decoded[3],0);
  for(const blue of [0,85]){
    assert.ok(decoded.some((alpha,i)=>i%4===3&&alpha===255&&decoded[i-3]===0&&decoded[i-2]===0&&decoded[i-1]===blue),
      'The transparent GIF lost opaque '+(blue?'deep blue':'black'));
  }
  await desktopMenu.click();
  await background.selectOption('green');
  const opaqueGif=new GifReader(await download('录制 GIF'));
  assert.equal(opaqueGif.frameInfo(0).transparent_index,null);
  const opaque=new Uint8Array(opaqueGif.width*opaqueGif.height*4);
  opaqueGif.decodeAndBlitFrameRGBA(0,opaque);
  assert.deepEqual(Array.from(opaque.subarray(0,4)),[0,255,0,255]);
  assert.ok(opaque.some((red,i)=>i%4===0&&red===36&&opaque[i+1]===0&&opaque[i+2]===0&&opaque[i+3]===255),
    'The opaque GIF should retain the original dark red palette entry');

  const mobile=await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await watchMicrophone(mobile);
  const downloads=[];
  mobile.on('download',file=>downloads.push(file.suggestedFilename()));
  await mobile.goto(url,{waitUntil:'domcontentloaded'});
  await mobile.getByText('LIVE / IKI',{exact:true}).waitFor();
  const menu=mobile.getByText('舞台工具',{exact:true});
  const mobileButton=name=>mobile.getByRole('button',{name,exact:true});
  const session=mobile.getByRole('group',{name:'使用中的舞台工具'});
  const mobileCanvas=mobile.getByLabel('数字人预览画布',{exact:true});
  const mobileFrame=()=>mobileCanvas.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>resolve(node.toDataURL()))));
  const rest=await mobileFrame();
  await expect(session).toHaveCount(0);
  await menu.tap();
  const panel=mobile.locator('.av-stage-tools[open]>div');
  const mobileStage=await mobile.getByTestId('avatar-stage').boundingBox(),mobilePanel=await panel.boundingBox();
  assert.ok(mobilePanel&&mobilePanel.y>=mobileStage.y+mobileStage.height-1,'Mobile tools cover the preview');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await expect(mobileButton('点头')).toBeInViewport({ratio:1});
  await mobile.locator('.av-stage-frame').scrollIntoViewIfNeeded();
  await mobile.screenshot({path:path.join(out,'stage-mobile.png')});

  // 展开面板时边录边点头：脸部仍能直接命中画布，导出确有动作，不只是按钮状态变化。
  await mobile.getByLabel('舞台背景',{exact:true}).selectOption('clear');
  const [clip]=await Promise.all([mobile.waitForEvent('download',{timeout:16000}),(async()=>{
    await mobileButton('录制 GIF').tap();
    await mobileButton('点头').tap();
    assert.ok(await mobileCanvas.evaluate(el=>{
      const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width*.5,r.y+r.height*.38)===el;
    }),'The face must stay visible while tapping an action');
    await expect.poll(async()=>await mobileFrame()!==rest,{intervals:[60],timeout:3000}).toBe(true);
  })()]);
  await clip.saveAs(path.join(out,'mobile-nod.gif'));
  const moving=new GifReader(await fs.readFile(await clip.path()));
  assert.equal(moving.numFrames(),30);
  const startFrame=Buffer.alloc(moving.width*moving.height*4),nextFrame=Buffer.alloc(startFrame.length);
  moving.decodeAndBlitFrameRGBA(0,startFrame);
  assert.equal(startFrame[3],0,'Transparent clip should not capture the stage UI');
  assert.ok(Array.from({length:moving.numFrames()-1},(_,i)=>i+1).some(i=>{
    nextFrame.fill(0);moving.decodeAndBlitFrameRGBA(i,nextFrame);return !startFrame.equals(nextFrame);
  }),'Recorded GIF should show the nod');

  // 同时启用口型和录制，收起后分别停止，两条会话互不打断。
  await mobileButton('麦克风驱动口型').tap();
  await expect(mobileButton('关闭麦克风')).toHaveAttribute('aria-pressed','true');
  await mobileButton('录制 WebM').tap();
  await menu.tap();
  const endMic=session.getByRole('button',{name:'关闭麦克风',exact:true});
  const cancel=session.getByRole('button',{name:'取消录制',exact:true});
  await expect(endMic).toBeVisible();
  await expect(cancel).toBeInViewport();
  await cancel.press('Enter');
  await expect(mobile.getByText('已取消录制。',{exact:true})).toBeVisible();
  await expect(menu).toBeFocused();
  assert.deepEqual(await mobile.evaluate(()=>window.avatarAudioTracks.map(track=>track.readyState)),['live']);
  await mobile.screenshot({path:path.join(out,'stage-mobile-mic.png')});
  await endMic.tap();
  await expect(session).toHaveCount(0);
  assert.deepEqual(await mobile.evaluate(()=>window.avatarAudioTracks.map(track=>track.readyState)),['ended']);
  assert.deepEqual(downloads,['pingx-avatar.gif'],'Cancelled recording must not download a file');
  await expect.poll(async()=>await mobileFrame()===rest).toBe(true);

  await menu.tap();
  await mobile.getByLabel('指针头身联动',{exact:true}).tap();
  await menu.tap();
  await mobileCanvas.scrollIntoViewIfNeeded();
  const area=await mobileCanvas.boundingBox();
  const x=Math.round(area.x+area.width/2),y=Math.round(area.y+area.height/2);
  const cdp=await mobile.context().newCDPSession(mobile);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-65,y}]});
  await expect.poll(async()=>await mobileFrame()!==rest,{timeout:2500}).toBe(true);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(async()=>await mobileFrame()===rest,{timeout:3500}).toBe(true);
  await cdp.detach();

  // 在浏览器还没交回麦克风时收起并取消；即使随后授权，也不能重新打开口型或占用轨道。
  await mobile.evaluate(()=>{
    const request=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=options=>new Promise((resolve,reject)=>{
      window.avatarGrantMic=()=>request(options).then(resolve,reject);
    });
  });
  await menu.tap();
  await mobileButton('麦克风驱动口型').tap();
  await mobile.waitForFunction(()=>typeof window.avatarGrantMic==='function');
  await menu.tap();
  await session.getByRole('button',{name:'取消麦克风授权',exact:true}).tap();
  await mobile.evaluate(()=>window.avatarGrantMic());
  await expect.poll(()=>mobile.evaluate(()=>window.avatarAudioTracks.map(track=>track.readyState))).toEqual(['ended','ended']);
  await expect(session).toHaveCount(0);

  // 窄屏也用同一坐标系：触摸 SVG 能移动标点，不会被底图画布拦截。
  await mobile.getByLabel('选择一张立绘',{exact:true}).setInputFiles({name:'point-mouth.png',mimeType:'image/png',buffer:Buffer.from(dotted,'base64')});
  await mobile.getByRole('region',{name:'单图生成角色'}).getByRole('alert').waitFor({timeout:40000});
  await mobileButton('手动微调五官').tap();
  const mobileDialog=mobile.getByRole('dialog',{name:'手动微调五官'});
  await checkLandmarkSurface(mobileDialog);
  await mobileDialog.getByRole('button',{name:'3. 嘴',exact:true}).tap();
  const mobileMarks=mobileDialog.locator('.av-landmark-preview'), rect=await mobileMarks.boundingBox();
  await mobileMarks.tap({position:{x:.46*rect.width,y:.65*rect.height}});
  const mouthX=await mobileDialog.getByRole('slider',{name:'嘴 · X',exact:true}).inputValue();
  const mouthY=await mobileDialog.getByRole('slider',{name:'嘴 · Y',exact:true}).inputValue();
  assert.ok(Math.abs(Number(mouthX)-118)<=1&&Math.abs(Number(mouthY)-166)<=1,'Touch coordinates did not move the mouth to the intended position');
  await mobile.screenshot({path:path.join(out,'portrait-points-mobile.png')});
  await mobileDialog.getByRole('button',{name:'取消',exact:true}).tap();
  await expect(mobileDialog).toBeHidden();
  assert.deepEqual(outside,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({video,transparent,gif:{width:gif.width,height:gif.height,frames:gif.numFrames()},out}));
}finally{await browser?.close();await app?.close();}
