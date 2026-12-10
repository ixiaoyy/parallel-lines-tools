import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { StandardParameter as P } from '@ikijs/format';
import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';

const external=process.env.AVATAR_STUDIO_BASE_URL;
const out=process.env.AVATAR_PROOFS||'test-results/avatar-expression';
await fs.mkdir(out,{recursive:true});
const app=external?null:await createServer({server:{host:'127.0.0.1',port:0,strictPort:true},clearScreen:false});
let browser;
try{
  await app?.listen();
  const base=external||'http://127.0.0.1:'+app.httpServer.address().port;
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',acceptDownloads:true,reducedMotion:'reduce'});
  // 冻结传给动画循环的时间戳，画布仍真实渲染，便于分辨跟随和表情是否各自改变了画面。
  await page.addInitScript(()=>{
    const nativeFrame=window.requestAnimationFrame.bind(window);
    let latest,held;
    window.requestAnimationFrame=callback=>nativeFrame(time=>{latest=time;callback(held??time);});
    window.holdAvatarTime=hold=>{held=hold?latest:undefined;};
  });
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(new URL('/ai-creative/avatar-studio',base).href,{waitUntil:'domcontentloaded'});
  const live=page.getByText('LIVE / IKI',{exact:true});
  await live.waitFor({timeout:60000});
  const canvas=page.getByLabel('数字人预览画布',{exact:true});
  const idle=page.getByRole('checkbox',{name:'待机动作',exact:true});
  const tracking=page.getByRole('checkbox',{name:'视线跟随',exact:true});
  // WebGL 不保留绘图缓冲，必须在引擎绘制完的同一帧采样。
  const canvasFrame=()=>canvas.evaluate(element=>new Promise(resolve=>requestAnimationFrame(()=>resolve(element.toDataURL()))));
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const button=name=>page.getByRole('button',{name,exact:true});
  // 保持指针在画布上，通过按钮事件切换或保存，检测预览中的眼球位置是否被写入。
  const press=async name=>{await button(name).evaluate(element=>element.click());await settle();};
  const download=async name=>{
    const [file]=await Promise.all([page.waitForEvent('download'),button(name).evaluate(element=>element.click())]);
    return fs.readFile(await file.path());
  };
  const aim=async fraction=>{
    const frame=await canvas.boundingBox();
    await page.mouse.move(frame.x+frame.width*fraction,frame.y+frame.height/2);
    await settle();
  };
  const readDraft=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('pingx.avatar-studio.v1')));
  const smile={[P.MouthForm]:.85,[P.MouthOpen]:.28,[P.Cheek]:.45,[P.EyeOpenLeft]:.72,[P.EyeOpenRight]:.72};

  await press('惊讶');
  await expect(button('惊讶')).toHaveAttribute('aria-pressed','true');
  await expect(idle).not.toBeChecked();
  await expect(tracking).not.toBeChecked();
  await press('自然');
  await expect(button('惊讶')).toHaveAttribute('aria-pressed','false');
  await expect(button('自然')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('slider',{name:/嘴巴开合/})).toHaveValue('0');
  await idle.check();
  await tracking.check();
  await aim(.85);
  await page.evaluate(()=>window.holdAvatarTime(true));
  await settle();

  const neutral=await canvasFrame();
  await press('微笑');
  await expect(button('微笑')).toHaveClass(/\bactive\b/);
  await expect(button('微笑')).toHaveAttribute('aria-pressed','true');
  await expect(idle).toBeChecked();
  await expect(tracking).toBeChecked();
  const right=await canvasFrame();
  assert.ok(right!==neutral,'The quick expression did not change the rendered character during idle');
  await page.screenshot({path:path.join(out,'smile-right.png')});
  await press('保存到本机');
  await page.getByText('已保存到当前浏览器',{exact:true}).waitFor();
  const firstDraft=await readDraft();
  assert.deepEqual(firstDraft.values,smile);
  const firstExport=JSON.parse(await download('导出 .iki'));
  const defaults=Object.fromEntries(firstExport.parameters.map(p=>[p.id,p.default]));
  const template=JSON.parse(await fs.readFile(new URL('../src/features/avatarStudio/xiaonuan.iki',import.meta.url),'utf8'));
  assert.deepEqual(defaults,Object.fromEntries(template.parameters.map(p=>[p.id,smile[p.id]??p.default])),
    'Only parameters declared by the model should receive static expression values');
  assert.deepEqual(firstExport.expressions,template.expressions,'Original model expressions changed or preview-only expressions leaked');

  await aim(.15);
  const left=await canvasFrame();
  assert.ok(left!==right,'Pointer follow did not change pixels while the quick expression and idle were both active');
  await page.screenshot({path:path.join(out,'smile-left.png')});
  const preview=await canvasFrame();
  const png=await download('记录效果 · PNG');
  await fs.writeFile(path.join(out,'snapshot.png'),png);
  // 比较解码后的像素，不要求 toBlob 和 toDataURL 的 PNG 编码字节相同。
  const pixels=await page.evaluate(async ({preview,png})=>{
    async function read(source){
      const img=new Image();img.src=source;await img.decode();
      const surface=document.createElement('canvas');surface.width=img.width;surface.height=img.height;
      const ctx=surface.getContext('2d');ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,img.width,img.height).data;
    }
    const [expected,actual]=await Promise.all([read(preview),read(png)]);
    return {same:expected.length===actual.length&&expected.every((value,i)=>value===actual[i]),
      visible:actual.some((value,i)=>i%4===3&&value>0)};
  },{preview,png:'data:image/png;base64,'+png.toString('base64')});
  assert.deepEqual(pixels,{same:true,visible:true},'PNG did not capture the current gaze frame');

  await page.evaluate(()=>window.holdAvatarTime(false));
  const moving=await canvas.evaluate((element,frame)=>new Promise(resolve=>{
    const deadline=performance.now()+1500;
    function sample(){
      if(element.toDataURL()!==frame)resolve(true);
      else if(performance.now()>=deadline)resolve(false);
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }),left);
  assert.ok(moving,'The published canvas stopped moving with idle checked');
  await page.waitForTimeout(320);
  await press('保存到本机');
  await page.getByText('已保存到当前浏览器',{exact:true}).waitFor();
  assert.deepEqual(await readDraft(),firstDraft,'Draft changed with pointer position or idle phase');
  assert.deepEqual(JSON.parse(await download('导出 .iki')),firstExport,'IKI export changed with pointer position or idle phase');

  await page.evaluate(()=>window.holdAvatarTime(true));
  await settle();
  const following=await canvasFrame();
  await page.mouse.move(1,1);
  await settle();
  assert.ok(await canvasFrame()!==following,'Leaving the canvas did not restore the expression with idle gaze');
  await press('惊讶');
  await expect(page.getByRole('slider',{name:/嘴角弧度/})).toHaveValue('0');
  await expect(page.getByRole('slider',{name:/嘴巴开合/})).toHaveValue('0.9');
  await press('自然');
  await expect(idle).toBeChecked();
  await expect(tracking).toBeChecked();
  await expect(page.getByRole('slider',{name:/嘴巴开合/})).toHaveValue('0');

  await press('微笑');
  const mouth=page.getByRole('slider',{name:/嘴巴开合/});
  await mouth.fill('0.6');
  await expect(button('微笑')).toHaveAttribute('aria-pressed','false');
  await expect(idle).not.toBeChecked();
  await expect(tracking).toBeChecked();
  await settle();
  await page.evaluate(()=>window.holdAvatarTime(false));
  await idle.check();
  await settle();
  await idle.uncheck();
  await expect(mouth).toHaveValue('0.6');
  await press('惊讶');
  await press('重置姿势');
  await expect(page.locator('.av-expression[aria-pressed=true]')).toHaveCount(0);
  await expect(mouth).toHaveValue('0');
  await expect(tracking).not.toBeChecked();

  await page.reload({waitUntil:'domcontentloaded'});
  await live.waitFor();
  await expect(mouth).toHaveValue('0.28');
  await expect(page.getByRole('slider',{name:/嘴角弧度/})).toHaveValue('0.85');
  await expect(idle).not.toBeChecked();
  await expect(tracking).not.toBeChecked();
  await page.getByLabel('打开 .iki 模型',{exact:true}).setInputFiles({
    name:'quick-smile.iki',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(firstExport))
  });
  await page.getByText('导入成功。文件未上传。',{exact:true}).waitFor();
  await live.waitFor();
  await idle.uncheck();
  await expect(mouth).toHaveValue('0.28');
  assert.deepEqual(JSON.parse(await download('导出 .iki')),firstExport,'The saved static pose did not round-trip');
  assert.deepEqual(errors,[]);
  console.log('Quick expressions: rendered expression, live idle and gaze, unchanged switches, static draft/IKI, and current-frame PNG passed.');
}finally{await browser?.close();await app?.close();}
