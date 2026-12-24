import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
  const page=await browser.newPage();await page.route('**/src/main.js*',route=>route.fulfill({contentType:'application/javascript',body:''}));await page.goto('http://localhost:5173',{waitUntil:'domcontentloaded'});
  const rendered=await page.evaluate(async()=>{
    const {GeneratedEngine}=await import('/src/generated-engine.js'),results={};
    for(const [name,speed,throttle,active] of [['idle',0,0,true],['drive',450,1,true],['coast',1400,0,true],['paused',450,1,false]]){
      const context=new OfflineAudioContext(1,48000*3,48000),engine=new GeneratedEngine(context,context.destination);await engine.loaded;
      if(!engine.ready)throw new Error(engine.error||'Engine worklet did not load');
      const state=new Float32Array(256);state[3]=1;state[12]=speed;state[16]=1;engine.update(state,{throttle},active);
      const buffer=await context.startRendering(),wave=buffer.getChannelData(0);let energy=0,peak=0,crossings=0;
      for(let i=48000;i<wave.length;i++){if(!Number.isFinite(wave[i]))throw new Error('Non-finite engine output');energy+=wave[i]*wave[i];peak=Math.max(peak,Math.abs(wave[i]));if(wave[i]*wave[i-1]<0)crossings++;}
      results[name]={rms:Math.sqrt(energy/(wave.length-48000)),peak,crossings,rpm:engine.rpm,gear:engine.dynamics.gear};
      if(name==='drive')results.driveWave=Array.from(wave);
    }
    return results;
  });
  const {driveWave,...stats}=rendered;console.log('Generated engine:',JSON.stringify(stats));
  assert.ok(stats.idle.rms>.0005,'audible real idle');assert.ok(stats.drive.rms>.005&&stats.drive.rms>stats.idle.rms*2,'load gives the motor body');
  assert.ok(stats.drive.crossings>stats.idle.crossings*1.5,'RPM changes the generated waveform');assert.ok(stats.coast.rms>.0005);assert.equal(stats.paused.peak,0);
  for(const result of Object.values(stats))assert.ok(result.peak<.98,'engine mix has headroom');
  mkdirSync('test-results',{recursive:true});const wav=Buffer.alloc(44+driveWave.length*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);for(let i=0;i<driveWave.length;i++)wav.writeInt16LE(Math.round(Math.max(-1,Math.min(1,driveWave[i]))*32767),44+i*2);writeFileSync('test-results/generated-engine-drive.wav',wav);
  console.log('Generated engine passed: real WASM AudioWorklet, idle/load/coasting/RPM response, silent paused state, finite samples and output headroom.');
}finally{await browser.close();}
