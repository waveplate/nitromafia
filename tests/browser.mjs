import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]}));
const errors=[];page.on('pageerror',error=>errors.push(error.message));
mkdirSync('test-results',{recursive:true});
const advance=async ticks=>{const start=await page.evaluate(()=>window.__freeplay.state()[36]);await page.waitForFunction(([start,ticks])=>window.__freeplay.state()[36]>=start+ticks,[start,ticks],{timeout:20000});};
try{
  await page.goto(process.env.TEST_URL||'http://localhost:5173/');
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,{timeout:30000});
  await page.screenshot({path:'test-results/welcome.png'});
  await page.click('#start');await page.waitForTimeout(300);
  assert.equal(await page.locator('#hud').getAttribute('class'),'visible');
  if(await page.evaluate(()=>!!window.__freeplay)){
    await page.keyboard.down('w');await page.keyboard.down('d');await advance(45);await page.keyboard.up('w');await page.keyboard.up('d');
    assert.ok(await page.evaluate(()=>window.__freeplay.state()[0]>2),'D steers right');
    await page.keyboard.press('r');
  }
  await page.keyboard.down('w');await page.keyboard.down('b');await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>15,null,{timeout:20000});await page.keyboard.up('w');await page.keyboard.up('b');
  assert.ok(Number(await page.locator('#speed').innerText())>15,'keyboard drives the car');
  await page.keyboard.press('r');await page.waitForTimeout(100);
  await page.keyboard.down('Space');await page.waitForFunction(()=>document.querySelector('#car-status').textContent.includes('AIRBORNE'),null,{timeout:10000});await page.keyboard.up('Space');
  assert.ok((await page.locator('#car-status').innerText()).includes('AIRBORNE'));
  await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.ok(await page.locator('#pause').isVisible());
  const clock=await page.locator('#session-time').innerText();await page.waitForTimeout(1100);assert.equal(await page.locator('#session-time').innerText(),clock);
  await page.locator('#unlimited').uncheck();await page.selectOption('#time-scale','0.5');await page.click('#resume');
  await page.keyboard.press('r');await page.keyboard.down('b');await page.waitForFunction(()=>Number(document.querySelector('#boost').textContent)<100,null,{timeout:10000});await page.keyboard.up('b');assert.ok(Number(await page.locator('#boost').innerText())<100);
  await page.keyboard.press('c');assert.equal(await page.locator('#camera-label').innerText(),'CAR CAM');
  if(await page.evaluate(()=>!!window.__freeplay)){
    await page.keyboard.press('r');await page.keyboard.down('v');await advance(40);
    assert.ok(await page.evaluate(()=>window.__freeplay.scene.camDirection.y<-.5),'rear view turns the camera around');
    await page.keyboard.up('v');await advance(40);
  }
  await page.keyboard.press('h');assert.ok(await page.locator('#controls').isVisible());await page.keyboard.press('h');
  await page.keyboard.press('r');await page.waitForTimeout(100);await page.keyboard.press('2');assert.equal(await page.locator('#toast').innerText(),'Ball popped up');
  if(await page.evaluate(()=>!!window.__freeplay)){
    await page.evaluate(()=>window.__freeplay.sim._sim_ball(0,5100,100,0,1400,0));
    await page.waitForFunction(()=>document.querySelector('#goals').textContent==='1',{timeout:5000});
  }
  await page.keyboard.press('r');await page.waitForTimeout(200);await page.screenshot({path:'test-results/freeplay.png'});
  await page.setViewportSize({width:844,height:390});await page.screenshot({path:'test-results/mobile.png'});
  await page.evaluate(()=>document.body.classList.add('touch-mode'));
  const touchBoost=await page.locator('[data-hold="boost"]').boundingBox();
  const client=await page.context().newCDPSession(page);await client.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchBoost.x+touchBoost.width/2,y:touchBoost.y+touchBoost.height/2,id:1}]});await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>0,null,{timeout:10000});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.ok(Number(await page.locator('#speed').innerText())>0,'touch boost drives the car');
  await page.keyboard.press('r');
  await page.evaluate(()=>{
    const buttons=Array.from({length:17},()=>({pressed:false,value:0}));buttons[7]={pressed:true,value:1};
    window.__testPad={mapping:'standard',axes:[.7,0,0,0],buttons};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[window.__testPad],configurable:true});
  });
  await page.waitForTimeout(700);assert.ok(Number(await page.locator('#speed').innerText())>0,'controller trigger drives the car');
  await page.evaluate(()=>window.__testPad.buttons[9]={pressed:true,value:1});
  await page.waitForFunction(()=>!document.querySelector('#pause').classList.contains('hidden'));assert.ok(await page.locator('#pause').isVisible(),'controller menu pauses');
  assert.deepEqual(errors,[]);console.log('Browser checks passed: load, steering, drive, boost, jump, pause, settings, cameras, controls, goals, ball tools, touch, controller, responsive layout.');
}finally{await browser.close();}
