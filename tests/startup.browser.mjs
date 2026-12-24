import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const base=process.env.TEST_URL||'http://localhost:5173';
mkdirSync('test-results',{recursive:true});
async function newPage(){
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});
    localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'performance',timeOfDay:'twilight'}));
  });
  return page;
}
async function assertLoading(page){
  await page.locator('#startup-screen').waitFor({state:'visible'});
  assert.equal(await page.locator('body').getAttribute('aria-busy'),'true');
  for(const selector of ['#hud','#welcome','#arena','#performance-hud'])assert.equal(await page.locator(selector).evaluate(node=>getComputedStyle(node).display),'none',`${selector} stays hidden while loading`);
  assert.ok(await page.locator('body').evaluate(node=>getComputedStyle(node).backgroundColor.match(/\d+/g).every(value=>Number(value)<45)),'the loading screen is dark before and after styles arrive');
}
try{
  // Block the entry module: the very first screen needs no JavaScript or downloaded styling.
  let release;const gate=new Promise(resolve=>release=resolve),page=await newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/src/main.js*',async route=>{await gate;await route.continue();});
  await page.goto(base,{waitUntil:'commit'});await assertLoading(page);
  await page.screenshot({path:'test-results/startup-delayed.png'});release();
  await page.waitForFunction(()=>window.__freeplay,null,{timeout:60000});
  assert.equal(await page.locator('#startup-screen').count(),0);assert.ok(await page.locator('#welcome').isVisible());
  assert.ok(await page.locator('.menu-name').first().evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=22));

  // Selection moves the whole menu along the orbit, even with background animation off.
  const positions=()=>page.locator('[data-menu]').evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};}));
  await page.waitForFunction(()=>window.__freeplay.consoleMenu.arcAngle===.21);
  const before=await positions();await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');
  await page.waitForFunction(()=>window.__freeplay.consoleMenu.arcAngle===0);
  const after=await positions();assert.ok(after.filter((p,i)=>Math.abs(p.x-before[i].x)>5&&Math.abs(p.y-before[i].y)>10).length>=3);
  await page.evaluate(()=>{
    const menu=window.__freeplay.consoleMenu,select=menu.select.bind(menu);window.__moves=[];
    menu.select=(...args)=>{if(args[0]!==menu.selected)window.__moves.push(args[0]);return select(...args);};
    window.__pad={index:0,connected:true,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.__pad]});
    window.__pad.buttons[13]={pressed:true,value:1};
  });
  await page.waitForFunction(()=>window.__moves.length>=5,null,{timeout:10000});
  await page.evaluate(()=>window.__pad.buttons[13]={pressed:false,value:0});
  await page.waitForFunction(()=>!window.__freeplay.consoleMenu.previousButtons[13]);
  const moves=await page.evaluate(()=>window.__moves.length);await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>window.__moves.length),moves,'release stops menu repeat');

  // Held D-pad works inside settings too, including slider adjustment.
  await page.click('#menu-settings');await page.evaluate(()=>{
    window.__focuses=[];document.querySelector('#pause').addEventListener('focusin',event=>window.__focuses.push(event.target.id));
    document.querySelector('#unlimited').focus();window.__pad.buttons[13]={pressed:true,value:1};
  });
  await page.waitForFunction(()=>new Set(window.__focuses).size>=4,null,{timeout:10000});
  await page.evaluate(()=>window.__pad.buttons[13]={pressed:false,value:0});
  await page.waitForFunction(()=>!window.__freeplay.consoleMenu.previousButtons[13]);
  await page.locator('#fov').focus();const fov=Number(await page.locator('#fov').inputValue());
  await page.evaluate(()=>window.__pad.buttons[14]={pressed:true,value:1});
  await page.waitForFunction(value=>Number(document.querySelector('#fov').value)<=value-4,fov,{timeout:10000});
  await page.evaluate(()=>window.__pad.buttons[14]={pressed:false,value:0});await page.click('#resume');

  // All menu choices remain reachable on phones and short landscape displays.
  for(const viewport of [{width:430,height:932},{width:390,height:667},{width:844,height:390}]){
    await page.setViewportSize(viewport);
    for(const index of [0,4]){
      await page.evaluate(index=>window.__freeplay.consoleMenu.select(index,true),index);
      await page.waitForFunction(()=>window.__freeplay.consoleMenu.arcAngle===(2-window.__freeplay.consoleMenu.selected)*.105);
      const bounds=await positions();
      for(let i=0;i<bounds.length;i++){
        const b=bounds[i];assert.ok(b.x>=0&&b.y>=(viewport.height<600?60:95)&&b.x+b.w<=viewport.width+1&&b.y+b.h<=viewport.height-64,`menu ${i} fits ${viewport.width}×${viewport.height}: ${JSON.stringify(b)}`);
        if(i)assert.ok(b.y>=bounds[i-1].y+bounds[i-1].h-1,'menu choices do not overlap');
      }
    }
    await page.screenshot({path:`test-results/menu-readable-${viewport.width}x${viewport.height}.png`});
  }
  await page.setViewportSize({width:1280,height:800});await page.click('#start');
  assert.ok(await page.locator('#camera-label').isVisible());assert.ok(await page.locator('#boost').evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=50));
  assert.equal(await page.locator('#boost-ring').evaluate(node=>getComputedStyle(node).stroke),'rgb(255, 182, 78)');
  assert.deepEqual(errors,[]);await page.close();

  // Slow WASM loading keeps the cover up until the actual arena is ready.
  const slow=await newPage();let releaseWasm;const wasmGate=new Promise(resolve=>releaseWasm=resolve);
  await slow.route('**/*.wasm',async route=>{await wasmGate;await route.continue();});
  await slow.goto(base,{waitUntil:'domcontentloaded'});await assertLoading(slow);releaseWasm();
  await slow.waitForFunction(()=>window.__freeplay,null,{timeout:60000});assert.equal(await slow.locator('#startup-screen').count(),0);await slow.close();

  // Missing entry modules and styles produce a readable error with reload, never raw UI.
  for(const resource of ['**/src/main.js*','**/src/console-menu.css*']){
    const broken=await newPage();await broken.route(resource,route=>route.abort('failed'));
    await broken.goto(base,{waitUntil:'domcontentloaded'});await broken.locator('#startup-retry').waitFor({state:'visible',timeout:60000});
    await assertLoading(broken);assert.equal(await broken.locator('#startup-status').innerText(),'Could not start the game');await broken.close();
  }
  console.log('Startup/UI checks passed: delayed JS/WASM, missing module/style recovery, no raw UI flash, orbit animation with static background, held D-pad menu/settings/sliders, readable responsive menus and orange boost HUD.');
}finally{await browser.close();}
