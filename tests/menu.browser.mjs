import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync } from 'node:fs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]}));
page.on('pageerror',error=>errors.push(error.message));mkdirSync('test-results',{recursive:true});
try{
  await page.goto('http://localhost:5173/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:30000});
  await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  assert.ok(await page.locator('#bindings').isVisible());
  assert.equal(await page.evaluate(()=>window.__freeplay.started),false,'controls can open before gameplay');
  await page.keyboard.press('Escape');assert.ok(await page.locator('#bindings').isHidden());
  // Back returns to the menu item that opened the panel.
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  assert.ok(await page.locator('#pause').isVisible());assert.equal(await page.locator('#pause-title').innerText(),'SETTINGS');
  assert.equal(await page.locator('#preview-goal').count(),0);
  await page.click('#settings-gameplay-tab');
  await page.locator('#sound').uncheck();assert.equal(await page.evaluate(()=>window.__freeplay.settings.sound),false);await page.locator('#sound').check();
  await page.click('#menu-credits');
  assert.ok(await page.locator('#credits').isVisible());await page.keyboard.press('Escape');assert.ok(await page.locator('#credits').isHidden());
  await page.keyboard.press('Escape');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  assert.ok(await page.locator('#welcome').isHidden());assert.equal(await page.evaluate(()=>window.__freeplay.started),true);
  await page.evaluate(()=>{const audio=window.__freeplay.sound,original=audio.goal.bind(audio);window.__goalSounds=0;audio.goal=(...args)=>{window.__goalSounds++;return original(...args);};window.__freeplay.sim._sim_ball(0,5100,100,0,1400,0);});
  await page.waitForFunction(()=>window.__goalSounds===1,null,{timeout:10000});
  await page.keyboard.press('Escape');await page.click('#return-menu');assert.ok(await page.locator('#welcome').isVisible());
  await page.evaluate(()=>{
    window.__menuPad={mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.__menuPad]});
  });
  await page.evaluate(()=>window.__menuPad.buttons[13]={pressed:true,value:1});
  await page.waitForFunction(()=>document.querySelector('#menu-match').classList.contains('selected'));
  await page.evaluate(()=>window.__menuPad.buttons[13]={pressed:false,value:0});
  await page.waitForFunction(()=>!window.__freeplay.consoleMenu.previousButtons[13]);
  await page.evaluate(()=>window.__menuPad.buttons[13]={pressed:true,value:1});
  await page.waitForFunction(()=>document.querySelector('#menu-controls').classList.contains('selected'));
  await page.evaluate(()=>{window.__menuPad.buttons[13]={pressed:false,value:0};window.__menuPad.buttons[0]={pressed:true,value:1};});
  await page.waitForFunction(()=>document.querySelector('#bindings').getClientRects().length>0);
  await page.evaluate(()=>{window.__menuPad.buttons[0]={pressed:false,value:0};window.__menuPad.buttons[1]={pressed:true,value:1};});
  await page.waitForFunction(()=>document.querySelector('#bindings').getClientRects().length===0);
  await page.evaluate(()=>window.__menuPad.buttons[1]={pressed:false,value:0});
  // Render the actual sound graph, so its impact, tail, stereo spread and output level are checked.
  const rendered=await page.evaluate(async()=>{
    const {GameAudio}=await import('/src/audio.js');
    const context=new OfflineAudioContext(2,48000*3,48000),audio=new GameAudio(context);audio.goal();
    const buffer=await context.startRendering();return {left:Array.from(buffer.getChannelData(0)),right:Array.from(buffer.getChannelData(1))};
  });
  let peak=0,attackEnergy=0,tailEnergy=0,stereoEnergy=0;
  for(let i=0;i<rendered.left.length;i++){
    const l=rendered.left[i],r=rendered.right[i];assert.ok(Number.isFinite(l)&&Number.isFinite(r));peak=Math.max(peak,Math.abs(l),Math.abs(r));
    if(i<14400)attackEnergy+=l*l;if(i>24000&&i<60000)tailEnergy+=l*l;stereoEnergy+=(l-r)**2;
  }
  const rms=Math.sqrt(attackEnergy/14400),tail=Math.sqrt(tailEnergy/36000),spread=Math.sqrt(stereoEnergy/rendered.left.length);
  assert.ok(peak>.25&&peak<.99,`strong unclipped impact: ${peak}`);assert.ok(rms>.06,`impact RMS ${rms}`);assert.ok(tail>.002,`audible decay ${tail}`);assert.ok(spread>.005,`stereo spread ${spread}`);
  const wav=Buffer.alloc(44+rendered.left.length*4);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(192000,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  for(let i=0;i<rendered.left.length;i++)for(let ch=0;ch<2;ch++){const sample=Math.max(-1,Math.min(1,ch?rendered.right[i]:rendered.left[i]));wav.writeInt16LE(Math.round(sample*32767),44+i*4+ch*2);}
  writeFileSync('test-results/goal-impact.wav',wav);
  assert.deepEqual(errors,[]);console.log(`Menu/audio checks passed: keyboard and gamepad navigation, pregame controls/settings/credits, sound mute, goal event, return to menu. Audio peak ${peak.toFixed(3)}, impact RMS ${rms.toFixed(3)}, tail ${tail.toFixed(3)}, stereo ${spread.toFixed(3)}.`);
}catch(error){await page.screenshot({path:'test-results/menu-failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();}
