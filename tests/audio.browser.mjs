import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:800,height:600}});
  // Only load the audio module: avoid rendering a full game during offline audio checks.
  await page.route('**/src/main.js*',route=>route.fulfill({contentType:'application/javascript',body:''}));
  await page.goto(process.env.TEST_URL||'http://localhost:5173',{waitUntil:'domcontentloaded'});
  const results=await page.evaluate(async()=>{
    const {RecordedSFX}=await import('/src/game-samples.js');
    const results={};
    for(const [name,speed,throttle,active] of [['idle',0,0,true],['drive',1100,1,true],['coast',1600,0,true],['paused',1100,1,false]]){
      const context=new OfflineAudioContext(1,48000*3,48000),samples=new RecordedSFX(context,context.destination);
      await samples.loaded;const state=new Float32Array(256);state[12]=speed;samples.update(state,{throttle},active);
      const buffer=await context.startRendering(),wave=buffer.getChannelData(0);let peak=0,energy=0;
      for(let i=48000;i<wave.length;i++){peak=Math.max(peak,Math.abs(wave[i]));energy+=wave[i]*wave[i];}
      results[name]={peak,rms:Math.sqrt(energy/(wave.length-48000)),decoded:samples.buffers.size};
    }
    const context=new OfflineAudioContext(1,48000,48000),samples=new RecordedSFX(context,context.destination);await samples.loaded;
    const events=[];samples.play=(...args)=>{events.push(args);return true;};
    for(let i=0;i<30;i++)samples.impact(i/29);
    results.hits=events;results.loops=Object.keys(samples.loops);return results;
  });
  assert.equal(results.drive.decoded,11);assert.ok(results.idle.rms<.005,'resting motor has a quiet idle');
  assert.ok(results.drive.rms>.015&&results.drive.rms>results.idle.rms*8,'motor is clearly audible under throttle');
  assert.ok(results.coast.rms>.003,'coasting uses its own audible motor layer');assert.equal(results.paused.peak,0,'menus and paused play have no engine loop');
  for(const name of ['idle','drive','coast'])assert.ok(results[name].peak<.95,`${name} engine mix has headroom`);
  assert.ok(results.hits.every(([name,,rate])=>name==='ball-hit-1'&&rate===1),'every impact uses the same clip and natural pitch');
  assert.ok(results.hits[0][1]<results.hits.at(-1)[1],'impact intensity changes volume');
  assert.deepEqual(results.loops,['engine-idle','engine-drive','engine-intake','engine-coast','boost-loop']);
  console.log('Recorded audio checks passed:',JSON.stringify({idle:results.idle,drive:results.drive,coast:results.coast,paused:results.paused}));
}finally{await browser.close();}
