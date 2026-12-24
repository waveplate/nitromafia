import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {spawn} from 'node:child_process';
let ownedServer;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
const page=await browser.newPage({viewport:{width:1000,height:800}}),errors=[];
mkdirSync('test-results',{recursive:true});page.on('pageerror',error=>errors.push(error.message));
await page.addInitScript(()=>{
  localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'performance',renderScale:.5,frameLimit:30,menuAnimation:false,fenceDetail:false,scenery:false,effects:false,grass:false}));
  window.pad={id:'UI controller',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.pad]});
});
const setButton=(button,pressed)=>page.evaluate(([button,pressed])=>window.pad.buttons[button]={pressed,value:Number(pressed)},[button,pressed]);
async function tap(button,predicate,arg){
  await setButton(button,true);await page.waitForFunction(button=>window.__freeplay.uiGamepad.previous[button]===true,button);
  if(predicate)await page.waitForFunction(predicate,arg,{timeout:10000});
  await setButton(button,false);await page.waitForFunction(button=>!window.__freeplay.uiGamepad.previous[button]&&!window.__freeplay.consoleMenu.previousButtons[button],button);
}
const selected=id=>page.waitForFunction(id=>window.__freeplay.uiGamepad.selected?.id===id,id,{timeout:10000});
try{
  const health=async()=>{try{return(await fetch((process.env.MATCH_SERVER||'http://127.0.0.1:4434')+'/health',{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}};
  if(!await health()){
    ownedServer=spawn('cargo',['run','--release','--manifest-path','server/Cargo.toml'],{stdio:['ignore','ignore','inherit']});
    const deadline=Date.now()+180000;while(!await health()){if(Date.now()>deadline)throw Error('Match server failed to start');await new Promise(resolve=>setTimeout(resolve,100));}
  }
  await page.goto(process.env.TEST_URL||'http://localhost:5173/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__freeplay&&!document.querySelector('#start').disabled,null,{timeout:45000});
  await page.waitForFunction(()=>document.querySelector('#online-badge').textContent==='0 online');
  for(const index of [1,2,3])await tap(13,index=>window.__freeplay.consoleMenu.selected===index,index);
  assert.equal(await page.evaluate(()=>document.activeElement.matches('[data-menu]')),false,'controller menu selection does not move browser focus');
  await tap(0,()=>!document.querySelector('#pause').classList.contains('hidden'));
  await selected('settings-gameplay-tab');await tap(13);await selected('unlimited');
  assert.equal(await page.locator('#unlimited').evaluate(node=>node.classList.contains('ui-selected')),true);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'','gamepad settings use their own cursor');
  await tap(0,()=>!document.querySelector('#unlimited').checked);
  await tap(15,()=>document.querySelector('#unlimited').checked);
  await tap(14,()=>!document.querySelector('#unlimited').checked);
  await tap(13);await selected('time-scale');
  await tap(0,()=>!document.querySelector('#ui-choice-menu').hidden);
  await tap(13);await tap(0,()=>document.querySelector('#time-scale').value==='0.75'&&document.querySelector('#ui-choice-menu').hidden);await selected('time-scale');
  await tap(0,()=>!document.querySelector('#ui-choice-menu').hidden);await tap(13);await tap(1,()=>document.querySelector('#ui-choice-menu').hidden);
  assert.equal(await page.locator('#time-scale').inputValue(),'0.75','B cancels without applying the highlighted option');
  await tap(0,()=>!document.querySelector('#ui-choice-menu').hidden);await page.evaluate(()=>window.__freeplay.uiGamepad.closeOverlays());assert.ok(await page.locator('#ui-choice-menu').isHidden(),'match/menu transitions dismiss transient menus');await selected('time-scale');
  await tap(13);await selected('fov');const fov=Number(await page.locator('#fov').inputValue());
  await setButton(15,true);await page.waitForFunction(fov=>Number(document.querySelector('#fov').value)>=fov+4,fov);await setButton(15,false);await page.waitForFunction(()=>!window.__freeplay.uiGamepad.previous[15]);
  await page.screenshot({path:'test-results/gamepad-settings-selection.png'});
  await tap(5,()=>window.__freeplay.systemOptions.activeTab==='graphics');await selected('graphics-preset');
  await tap(0,()=>!document.querySelector('#ui-choice-menu').hidden);await tap(13);await page.screenshot({path:'test-results/gamepad-option-picker.png'});await tap(0,()=>document.querySelector('#graphics-preset').value==='balanced');
  await tap(14,()=>document.querySelector('#graphics-preset').value==='performance');
  await tap(4,()=>window.__freeplay.systemOptions.activeTab==='gameplay');await selected('fov');
  await tap(1,()=>document.querySelector('#pause').classList.contains('hidden'));
  assert.equal(await page.evaluate(()=>window.__freeplay.consoleMenu.selected),3,'Back restores the original main-menu selection');
  await tap(12,index=>window.__freeplay.consoleMenu.selected===index,2);await tap(0,()=>!document.querySelector('#settings-controls').hidden);await selected('control-mode');
  await tap(0,()=>!document.querySelector('#ui-choice-menu').hidden);await tap(13);await tap(13);await tap(0,()=>document.querySelector('#control-mode').value==='gamepad');
  assert.equal(await page.evaluate(()=>window.__freeplay.input.config.mode),'gamepad');
  await tap(1,()=>document.querySelector('#pause').classList.contains('hidden'));
  await tap(12,index=>window.__freeplay.consoleMenu.selected===index,1);await tap(0,()=>!document.querySelector('#online-lobby').classList.contains('hidden'));
  await tap(15,()=>window.__freeplay.uiGamepad.selected?.dataset.queue==='2v2');await tap(14,()=>window.__freeplay.uiGamepad.selected?.dataset.queue==='1v1');
  await tap(12);await selected('online-name');const name=await page.locator('#online-name').inputValue();
  await tap(0,()=>!document.querySelector('#screen-keyboard').hidden);await tap(0);await tap(15);await tap(0);
  await tap(1,()=>document.querySelector('#screen-keyboard').hidden);assert.equal(await page.locator('#online-name').inputValue(),name,'B cancels text entry and restores the parent control');await selected('online-name');
  await tap(0,()=>!document.querySelector('#screen-keyboard').hidden);
  await setButton(2,true);await page.waitForFunction(()=>window.__freeplay.uiGamepad.keyboard.value==='',null,{timeout:10000});await setButton(2,false);await page.waitForFunction(()=>!window.__freeplay.uiGamepad.previous[2]);
  await tap(0);await tap(15);await tap(0);await tap(9,()=>document.querySelector('#screen-keyboard').hidden);
  assert.equal(await page.locator('#online-name').inputValue(),'12','Start commits virtual-keyboard text');
  await tap(1,()=>document.querySelector('#online-lobby').classList.contains('hidden'));
  await tap(12,index=>window.__freeplay.consoleMenu.selected===index,0);
  await page.evaluate(()=>{window.__freeplay.input.config.mode='keyboard';window.__freeplay.scene.antialias.render=()=>{};});
  await tap(0,()=>window.__freeplay.started);await page.keyboard.down('w');
  const tick=await page.evaluate(()=>window.__freeplay.state()[36]);
  // Headless windows keep virtual focus; deliver the same browser events deterministically.
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.waitForFunction(()=>window.__freeplay.input.background);
  assert.equal(await page.evaluate(()=>window.__freeplay.paused),false);assert.ok(await page.locator('#pause').isHidden());
  assert.equal(await page.evaluate(()=>window.__freeplay.input.read().throttle),0,'focus loss releases held controls');
  await page.waitForFunction(tick=>window.__freeplay.state()[36]>tick+20,tick);
  await page.evaluate(()=>{window.__freeplay.input.config.mode='mouse';document.dispatchEvent(new Event('pointerlockchange'));});await page.waitForTimeout(50);
  assert.ok(await page.locator('#pause').isHidden(),'pointer-lock loss in the background cannot open Pause');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.keyboard.up('w');
  await page.evaluate(()=>window.__freeplay.input.config.mode='keyboard');
  assert.equal(await page.evaluate(()=>window.__freeplay.input.read().throttle),0,'returning does not restore a stuck key');
  assert.equal(await page.evaluate(async()=>(await(await fetch('/api/lobby')).json()).online),0,'solo practice does not count online');
  await tap(9,()=>window.__freeplay.paused);await selected('resume');await tap(1,()=>!window.__freeplay.paused);
  assert.deepEqual(errors,[]);
  console.log('Gamepad UI passed: custom selection, spatial grids, checkboxes, held sliders, option confirm/cancel, bumper tabs, back/selection restoration, virtual keyboard, Start/B pause, and focus loss without an automatic menu.');
}catch(error){console.error(await page.evaluate(()=>({panel:window.__freeplay?.uiGamepad.topPanel()?.id,selected:window.__freeplay?.uiGamepad.selected?.outerHTML,active:document.activeElement.id,mode:document.body.dataset.uiInput})).catch(()=>({})));await page.screenshot({path:'test-results/gamepad-ui-failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();ownedServer?.kill('SIGINT');}
