import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { StandardParameter as P } from '@ikijs/format';
import { createServer } from 'vite';

const app=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
let browser;
try{
  await app.listen();
  const url='http://127.0.0.1:'+app.httpServer.address().port+'/ai-creative/avatar-studio';
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const ids=[P.EyeballX,P.EyeballY,P.AngleY,P.MouthForm,P.MouthOpen,P.AngleZ];
  const initial=[.55,-.3,4,.1,.26,-2];
  const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.005,`expected ${expected}, got ${actual}`);
  for(const warm of [true,false]){
    const page=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce'});
    // 用真实草稿入口装配两套模型和相同的非零姿势，回位不能用默认值冒充。
    await page.addInitScript(({warm,values})=>{
      localStorage.setItem('pingx.avatar-studio.v1',JSON.stringify({version:1,warm,look:{preset:'twilight'},values}));
      const frame=requestAnimationFrame.bind(window);
      window.requestAnimationFrame=cb=>frame(time=>cb(window.nodTime??time));
    },{warm,values:Object.fromEntries(ids.map((id,i)=>[id,initial[i]]))});
    const engineRequest=page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/@ikijs_engine.js'));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.getByText('LIVE / IKI',{exact:true}).waitFor({timeout:60000});
    await expect(page.getByRole('button',{name:warm?'小暖':'暮蓝',exact:true})).toHaveAttribute('aria-pressed','true');
    // 读取开发页真正加载的播放器；不替换引擎，不给产品加调试接口。
    await page.evaluate(async url=>{
      const {IkiPlayer}=await import(url);
      const write=IkiPlayer.prototype.setParameter;
      IkiPlayer.prototype.setParameter=function(...args){
        window.nodPlayer=this;
        IkiPlayer.prototype.setParameter=write;
        return write.apply(this,args);
      };
    },(await engineRequest).url());
    await page.getByText('舞台工具',{exact:true}).click();
    const holdTimes=[175,250,325,400,475,550,620,645];
    const times=warm?[...holdTimes,880,1255,1505]:[175,430,805];
    const stages=await page.getByRole('button',{name:'点头',exact:true}).evaluate(async (button,{ids,times})=>{
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      // 每次采样给同一时刻两帧：一次写预览参数，一次让已装配的 WebGL 模型绘制。
      const sample=async()=>{await frame();await frame();return ids.map(id=>window.nodPlayer.getParameter(id));};
      const samples=[await sample()];
      const start=performance.now();
      button.click();
      for(const ms of times){
        window.nodTime=start+ms;
        samples.push(await sample());
      }
      return samples;
    },{ids,times});
    const rest=stages[0];
    rest.forEach((value,i)=>close(value,initial[i]));
    for(const pose of stages){close(pose[4],rest[4]);close(pose[5],rest[5]);}
    stages.at(-1).forEach((value,i)=>close(value,rest[i]));
    if(warm){
      // 视线已收回后，持续注视到低头前；站在正面时不靠嘴角或头部提前做动作。
      for(const held of stages.slice(1,1+holdTimes.length)){
        close(held[0],0);close(held[1],0);close(held[2],rest[2]);close(held[3],rest[3]);
      }
      const [low,rise]=stages.slice(1+holdTimes.length);
      assert.ok(low[2]<rest[2]-6&&low[2]>rest[2]-7.5,'小暖应当只轻点一次头');
      close(low[3],rest[3]);close(rise[2],rest[2]);
      assert.ok(rise[3]>rest[3]+.1&&rise[3]<rest[3]+.4,'嘴角应在抬头时才轻微上扬');
    }else{
      const [,look,low]=stages;
      assert.ok(look[2]<rest[2]-5&&low[2]<rest[2]-9,'暮蓝仍直接点头，保留原幅度');
      for(const pose of stages){close(pose[0],rest[0]);close(pose[1],rest[1]);close(pose[3],rest[3]);}
    }
    await page.close();
  }
  console.log('通过：小暖分段点头并回到手调姿势，暮蓝保留原点头，两者均不改嘴巴开合。');
}finally{await browser?.close();await app.close();}
