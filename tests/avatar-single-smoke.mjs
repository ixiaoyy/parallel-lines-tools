import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const out=process.env.AVATAR_PROOFS || 'test-results/avatar-single';
let extra=process.argv[2];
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
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',acceptDownloads:true,reducedMotion:'reduce'});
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
  if(!extra){
    await page.getByRole('button',{name:'暮蓝',exact:true}).click();
    await page.getByText('正在装配角色…',{exact:true}).waitFor();
    await live.waitFor();
    await page.getByRole('button',{name:'重置姿势'}).click();
    const [second]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'记录效果 · PNG'}).click()]);
    extra=path.join(out,'twilight-flat.png');
    await second.saveAs(extra);
  }
  const canvas=page.getByLabel('数字人预览画布',{exact:true});
  const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const poseShot=async (key,suffix)=>{
    await settled();
    return canvas.screenshot({path:path.join(out,key+'-'+suffix+'.png')});
  };
  async function fixedBackground(a,b){
    return page.evaluate(async (images)=>{
      const pixels=await Promise.all(images.map(async source=>{
        const img=new Image();
        img.src='data:image/png;base64,'+source;
        await img.decode();
        const pixels=document.createElement('canvas');
        pixels.width=img.width;pixels.height=img.height;
        const ctx=pixels.getContext('2d');
        ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,img.width,img.height);
      }));
      const [left,right]=pixels;
      if(left.width!==right.width||left.height!==right.height)return false;
      for(let y=0;y<left.height;y++){
        if(y>=left.height*.11&&y<left.height*.79)continue;
        for(let x=0;x<left.width*4;x++){
          const p=y*left.width*4+x;
          if(left.data[p]!==right.data[p])return false;
        }
      }
      return true;
    },[a.toString('base64'),b.toString('base64')]);
  }
  const select=page.getByLabel('选择一张立绘',{exact:true});
  const failure=page.getByRole('region',{name:'单图生成角色'}).getByRole('alert');
  const generated=page.getByText(/^角色已生成。/);
  const make=async (file, key)=>{
    const since=performance.now();
    await select.setInputFiles(file);
    await page.waitForFunction(()=>!document.querySelector('.av-single-pick input').disabled,{},{timeout:40_000});
    if(await failure.count())throw Error(key+': '+await failure.innerText());
    await generated.waitFor({timeout:10_000});
    await page.getByRole('button',{name:'预览眨眼'}).waitFor({timeout:10_000});
    await live.waitFor({timeout:10_000});
    const ms=Math.round(performance.now()-since);
    // 切到单图后会多出滑杆和预览动作，桌面仍应能直接操作导出。
    if(key==='xiaonuan'){
      await expect(page.getByTestId('avatar-stage')).toBeInViewport({ratio:1});
      await expect(page.locator('.av-stage-actions')).toBeInViewport({ratio:1});
      await expect(page.locator('.av-save')).toBeInViewport({ratio:1});
      await page.screenshot({path:path.join(out,'desktop-first-screen.png')});
    }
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
    await settled();
    const mouth=page.getByRole('slider',{name:'嘴巴开合',exact:true});
    // 在同一帧来源里先确认眨眼已经画出来，再改嘴型。必须在眨眼
    // 自然结束前恢复，避免整页截图恰好抓到过渡帧或把自然结束当打断。
    const interrupt=await page.evaluate(({blink,slider})=>new Promise(resolve=>{
      const scene=document.querySelector('.av-canvas');
      const value=slider.closest('label').querySelector('output');
      const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      function adjust(next){
        set.call(slider,next);
        slider.dispatchEvent(new Event('input',{bubbles:true}));
      }
      requestAnimationFrame(()=>{
        const neutral=scene.toDataURL('image/png');
        blink.click();
        const start=performance.now();
        let stage=0;
        const frame=()=>{
          const elapsed=performance.now()-start;
          if(elapsed>=435)return resolve({restored:false,stage,elapsed,value:value.textContent});
          const png=scene.toDataURL('image/png');
          if(stage===0&&png!==neutral){
            adjust('0.25');
            stage=1;
          }else if(stage===1&&value.textContent==='0.25'){
            adjust('0');
            stage=2;
          }else if(stage===2&&value.textContent==='0'&&png===neutral){
            return resolve({restored:true,stage,elapsed});
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }),{blink:await page.getByRole('button',{name:'预览眨眼'}).elementHandle(),slider:await mouth.elementHandle()});
    assert.ok(interrupt.restored,key+': changing the mouth did not interrupt a visible blink: '+JSON.stringify(interrupt));
    const turn=page.getByRole('slider',{name:'转头',exact:true});
    assert.equal(await turn.getAttribute('min'),'-10');
    assert.equal(await turn.getAttribute('max'),'10');
    const closed=page.getByRole('slider',{name:'左眼开合',exact:true});
    const closedRight=page.getByRole('slider',{name:'右眼开合',exact:true});
    await turn.fill('-10');
    const left=await poseShot(key,'turn-left');
    await turn.fill('10');
    const right=await poseShot(key,'turn-right');
    assert.ok(!left.equals(right)&&!left.equals(rest)&&!right.equals(rest),key+': both turn directions must visibly differ from neutral');
    assert.ok(await fixedBackground(left,right),key+': turning moved stationary background or shoulders');
    await turn.fill('0');
    assert.ok(rest.equals(await poseShot(key,'turn-neutral')),key+': returning the turn slider to zero changed the original pose');
    for(const [direction,value] of [['left','-10'],['right','10']]){
      await turn.fill(value);
      const baseline=direction==='left'?left:right;
      await closed.fill('0'); await closedRight.fill('0');
      const withBlink=await poseShot(key,'turn-'+direction+'-blink');
      await mouth.fill('1');
      const withBoth=await poseShot(key,'turn-'+direction+'-blink-mouth');
      assert.ok(!baseline.equals(withBlink)&&!withBlink.equals(withBoth),key+': blink and mouth did not both change the turned preview');
      assert.equal(await turn.inputValue(),value);
      await closed.fill('1'); await closedRight.fill('1'); await mouth.fill('0');
    }
    const tilt=page.getByRole('slider',{name:'歪头',exact:true});
    assert.equal(await tilt.getAttribute('min'),'-6');
    assert.equal(await tilt.getAttribute('max'),'6');
    await tilt.fill('-6');
    const tiltLeft=await poseShot(key,'tilt-left');
    await tilt.fill('6');
    const tiltRight=await poseShot(key,'tilt-right');
    assert.ok(!tiltLeft.equals(tiltRight)&&!tiltLeft.equals(right)&&!tiltRight.equals(right),
      key+': both tilt directions must visibly differ from zero while turned');
    assert.ok(await fixedBackground(tiltLeft,tiltRight),key+': tilt moved stationary background or shoulders');
    await turn.fill('-10'); await tilt.fill('-6');
    const held=await poseShot(key,'head-held');
    await turn.fill('10'); await tilt.fill('6');

    // 点头、眨眼和张嘴同时播放时拖动两个头部滑杆；结束后回到用户选定的组合。
    const blinkButton=await page.getByRole('button',{name:'预览眨眼'}).elementHandle();
    const mouthButton=await page.getByRole('button',{name:'预览张嘴'}).elementHandle();
    const nodButton=await page.getByRole('button',{name:'预览点头'}).elementHandle();
    const turnInput=await turn.elementHandle();
    const tiltInput=await tilt.elementHandle();
    const moving=await page.evaluate(({blink,mouth,nod,head,roll})=>new Promise(resolve=>{
      const scene=document.querySelector('.av-canvas');
      const samples=new Set();
      const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      blink.click();mouth.click();nod.click();
      const start=performance.now();
      let turned=false;
      const frame=()=>{
        const elapsed=performance.now()-start;
        if(elapsed>=105&&!turned){
          set.call(head,'-10');
          head.dispatchEvent(new Event('input',{bubbles:true}));
          set.call(roll,'-6');
          roll.dispatchEvent(new Event('input',{bubbles:true}));
          turned=true;
        }
        samples.add(scene.toDataURL('image/png'));
        if(elapsed<900)requestAnimationFrame(frame);
        else resolve(samples.size);
      };
      requestAnimationFrame(frame);
    }),{blink:blinkButton,mouth:mouthButton,nod:nodButton,head:turnInput,roll:tiltInput});
    assert.ok(moving>=4,key+': concurrent head and expression actions did not render intermediate poses');
    assert.equal(await turn.inputValue(),'-10');
    assert.equal(await tilt.inputValue(),'-6');
    assert.ok(held.equals(await poseShot(key,'head-after-preview')),key+': overlapping previews did not return to the selected head pose');

    // 保持已调好的闭眼和张嘴，再单独点头，验证它在组合姿势上生效而非把其他值清零。
    await closed.fill('0'); await closedRight.fill('0'); await mouth.fill('1');
    const expressive=await poseShot(key,'head-held-expression');
    const distinctNod=await nodButton.evaluate(button=>new Promise(resolve=>{
      const scene=document.querySelector('.av-canvas');
      requestAnimationFrame(()=>{
        const pose=scene.toDataURL('image/png');
        let middle='';
        const start=performance.now();
        button.click();
        const frame=()=>{
          const elapsed=performance.now()-start;
          if(elapsed>=350&&!middle)middle=scene.toDataURL('image/png');
          if(elapsed<900)requestAnimationFrame(frame);
          else resolve(Boolean(middle&&middle!==pose));
        };
        requestAnimationFrame(frame);
      });
    }));
    assert.ok(distinctNod,key+': nod did not move the portrait while its expressions were held');
    assert.ok(expressive.equals(await poseShot(key,'head-after-nod')),key+': nod changed the held expression or head pose');
    await closed.fill('1'); await closedRight.fill('1'); await mouth.fill('0');
    await page.getByRole('button',{name:'预览点头'}).click();
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出 .iki'}).click()]);
    const model=JSON.parse(await fs.readFile(await download.path(),'utf8'));
    assert.equal(model.generator.tool,'pingx-single-portrait@0.1');
    assert.equal(model.parts.length,4);
    assert.ok(model.parts.slice(1).every(part=>part.bindings.length===1));
    assert.ok(model.parts.every(part=>part.mesh&&['ParamAngleX','ParamAngleY','ParamAngleZ']
      .every(id=>part.warps.some(warp=>warp.parameter===id))));
    assert.equal(model.parameters.find(param=>param.id==='ParamAngleY').default,0,
      'The transient nod was written as an exported pose');
    assert.equal(model.parameters.find(param=>param.id==='ParamAngleZ').default,-6);
    assert.equal(model.parameters.find(param=>param.id==='ParamAngleX').default,-10);
    if(key==='xiaonuan'){
      await page.getByLabel('打开 .iki 模型',{exact:true}).setInputFiles({
        name:'single-turn.iki',mimeType:'application/json',buffer:await fs.readFile(await download.path())
      });
      await page.getByText('导入成功。文件未上传。',{exact:true}).waitFor();
      await live.waitFor();
      assert.equal(await turn.inputValue(),'-10');
      assert.equal(await tilt.inputValue(),'-6');
      assert.ok(held.equals(await poseShot(key,'head-reopened')),key+': exported head pose did not reopen at the same pose');

      // 已有只支持左右转的单图 .iki 仍可打开，不虚构点头或歪头按钮。
      const legacy=JSON.parse(JSON.stringify(model));
      const legacyHead=id=>id==='ParamAngleY'||id==='ParamAngleZ';
      legacy.parameters=legacy.parameters.filter(param=>!legacyHead(param.id));
      legacy.parts.forEach(part=>{part.warps=part.warps.filter(warp=>!legacyHead(warp.parameter));});
      await page.getByLabel('打开 .iki 模型',{exact:true}).setInputFiles({
        name:'single-turn-legacy.iki',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))
      });
      await live.waitFor();
      await tilt.waitFor({state:'hidden'});
      assert.equal(await turn.inputValue(),'-10');
      assert.equal(await page.getByRole('button',{name:'预览点头',exact:true}).count(),0);
    }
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
  assert.equal(await page.getByRole('slider',{name:'转头',exact:true}).inputValue(),'-10');
  // 偏斜原图仍能做表情时，只不提供转头。测试素材也只传一张 PNG。
  const tilted=await page.evaluate(async encoded=>{
    const img=new Image();
    img.src='data:image/png;base64,'+encoded;
    await img.decode();
    const flat=document.createElement('canvas');
    flat.width=img.width;flat.height=img.height;
    const ctx=flat.getContext('2d');
    ctx.translate(flat.width/2,flat.height/2);
    ctx.rotate(.22);
    ctx.drawImage(img,-flat.width/2,-flat.height/2);
    return flat.toDataURL().split(',')[1];
  },(await fs.readFile(fixture)).toString('base64'));
  await select.setInputFiles({name:'tilted.png',mimeType:'image/png',buffer:Buffer.from(tilted,'base64')});
  await page.getByText(/当前图片暂不支持转头/).waitFor({timeout:40_000});
  await live.waitFor();
  await page.getByRole('slider',{name:'转头',exact:true}).waitFor({state:'hidden'});
  assert.equal(await page.getByRole('slider',{name:'歪头',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'预览点头',exact:true}).count(),0);
  await page.getByRole('button',{name:'预览张嘴'}).waitFor();
  const mobile=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});
  await monitor(mobile);
  await mobile.goto(route,{waitUntil:'domcontentloaded'});
  const mobileFile=mobile.getByLabel('选择一张立绘',{exact:true});
  await expect(mobileFile).toBeInViewport({ratio:1});
  await mobileFile.setInputFiles(extra||fixture);
  await mobile.getByText(/^角色已生成。/).waitFor({timeout:40_000});
  await mobile.getByRole('button',{name:'预览张嘴'}).waitFor({timeout:10_000});
  await mobile.getByText('LIVE / IKI',{exact:true}).waitFor();
  const mobileTurn=mobile.getByRole('slider',{name:'转头',exact:true});
  const mobileTilt=mobile.getByRole('slider',{name:'歪头',exact:true});
  await mobileTurn.fill('10'); await mobileTilt.fill('-6');
  await mobile.getByRole('button',{name:'预览点头'}).click();
  assert.equal(await mobileTurn.inputValue(),'10');
  assert.equal(await mobileTilt.inputValue(),'-6');
  const sliderBox=await mobileTurn.boundingBox();
  const tiltBox=await mobileTilt.boundingBox();
  const nodBox=await mobile.getByRole('button',{name:'预览点头'}).boundingBox();
  const mouthBox=await mobile.getByRole('button',{name:'预览张嘴'}).boundingBox();
  assert.ok(sliderBox&&tiltBox&&nodBox&&mouthBox&&sliderBox.y>=0&&tiltBox.y>=0&&mouthBox.y+mouthBox.height<=844,
    'Mobile head and expression controls cannot be used together in the viewport');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  await mobile.screenshot({path:path.join(out,'mobile.png')});
  assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({stats,out}));
} finally { await browser?.close(); await app?.close(); }
