import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {spawn} from 'node:child_process';

const url=process.env.TEST_URL||'http://localhost:5173',serverUrl=process.env.MATCH_SERVER||'http://127.0.0.1:4434';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const health=async()=>{try{return await(await fetch(serverUrl+'/health',{signal:AbortSignal.timeout(1000)})).json();}catch{return null;}};
async function waitHealth(predicate,timeout=15000){for(const end=Date.now()+timeout;Date.now()<end;){const value=await health();if(value&&predicate(value))return;await delay(100);}throw Error('Server health timeout');}
let browser,ownedServer;const pages=[],errors=[];mkdirSync('test-results',{recursive:true});
try{
  if(!await health()){ownedServer=spawn('cargo',['run','--release','--manifest-path','server/Cargo.toml'],{stdio:['ignore','ignore','inherit']});await waitHealth(h=>h.ok,180000);}
  await waitHealth(h=>h.players===0&&h.matches===0);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  for(let i=0;i<2;i++){
    const context=await browser.newContext({viewport:{width:800,height:600}});
    await context.addInitScript(()=>{Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'performance',renderScale:.5,frameLimit:30,menuAnimation:false,fenceDetail:false,scenery:false,effects:false}));});
    const page=await context.newPage();pages.push(page);page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__freeplay&&!document.querySelector('#menu-match').disabled,null,{timeout:45000});
    await page.evaluate(()=>{window.goals=[];window.__freeplay.network.addEventListener('goal',event=>window.goals.push(event.detail));});
  }
  const [blue,orange]=pages;
  // Keep one real renderer for the replay image; the other still updates all scene transforms.
  await orange.evaluate(()=>window.__freeplay.scene.renderer.render=()=>{});
  await blue.click('#menu-match');await blue.fill('#online-room-name','Replay test');await blue.check('#online-room-private');await blue.click('#online-create button');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');const code=await blue.evaluate(()=>window.__freeplay.network.room);
  await orange.click('#menu-match');await orange.fill('#online-room-code',code);await orange.click('#online-join button');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.network.latest?.phase===1,null,{timeout:15000});
  // Score using ordinary controls and authoritative collisions, with the other car clear of the shot.
  await orange.bringToFront();if(await orange.locator('#pause').isVisible())await orange.click('#resume');
  await orange.keyboard.down('w');await orange.keyboard.down('d');await orange.keyboard.down('b');await delay(1200);await orange.keyboard.up('w');await orange.keyboard.up('d');await orange.keyboard.up('b');
  await blue.bringToFront();if(await blue.locator('#pause').isVisible())await blue.click('#resume');
  await blue.keyboard.down('w');
  await blue.waitForFunction(()=>window.goals.length===1,null,{timeout:15000});await blue.keyboard.up('w');await blue.keyboard.up('b');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.network.latest?.phase===4&&window.__freeplay.scene.replaying,null,{timeout:10000});
  const tick=await blue.evaluate(()=>window.__freeplay.network.replay.playbackTick),clock=await blue.evaluate(()=>window.__freeplay.network.latest.remaining);
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.replay.goal.tick),await orange.evaluate(()=>window.__freeplay.network.replay.goal.tick));
  await blue.waitForFunction(tick=>window.__freeplay.network.replay.playbackTick>tick+30,tick);
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.latest.remaining),clock,'the authoritative match clock stops for replay');
  assert.ok(await blue.evaluate(()=>Math.abs(window.__freeplay.scene.ball.position.y-window.__freeplay.network.latest.state[21])>100),'recorded ball moves independently of the live world');
  assert.ok(await blue.evaluate(()=>window.__freeplay.network.replay.byteLength<160000),'the eight-second history stays small');
  await blue.keyboard.down('w');await delay(100);await blue.keyboard.up('w');
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.controls.throttle),0,'replay cannot send driving input');
  await blue.evaluate(()=>document.querySelector('[data-performance=dismiss]')?.click());await blue.screenshot({path:'test-results/goal-replay.png'});
  await orange.evaluate(()=>document.querySelector('#replay-skip').click());
  await orange.waitForFunction(()=>!window.__freeplay.scene.replaying&&window.__freeplay.network.latest.phase===4);
  assert.ok(await blue.evaluate(()=>window.__freeplay.network.replay.playing),'skipping only changes the local view');
  assert.equal(await orange.locator('#goal-replay strong').textContent(),'NEXT KICKOFF');
  await blue.keyboard.press('Space');await blue.waitForFunction(()=>!window.__freeplay.scene.replaying);
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.latest.phase),4,'the keyboard shortcut skips only the view');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.network.latest.phase===0&&!window.__freeplay.network.replay.inReplay&&!window.__freeplay.scene.replaying,null,{timeout:10000});
  assert.ok(await blue.locator('#goal-replay').isHidden());assert.ok(await blue.evaluate(()=>Math.abs(window.__freeplay.scene.ball.position.y)<1));
  await blue.keyboard.press('Escape');await blue.click('#return-menu');
  await orange.waitForFunction(()=>window.__freeplay.network.status==='ended');await orange.click('#match-exit');
  await waitHealth(h=>h.players===0&&h.matches===0);assert.deepEqual(errors,[]);
  console.log('Goal replay passed: real goal, synchronized rewind, camera, frozen clock/input, bounded history, local skip and authoritative kickoff.');
}catch(error){for(let i=0;i<pages.length;i++){console.error('Replay client '+i,await pages[i].evaluate(()=>({status:window.__freeplay?.network.status,phase:window.__freeplay?.network.latest?.phase,position:window.__freeplay?.state().slice(0,3),ball:window.__freeplay?.state().slice(20,23),goals:window.goals})).catch(()=>({})));await pages[i].screenshot({path:'test-results/replay-failure-'+i+'.png'}).catch(()=>{});}throw error;}
finally{await browser?.close();ownedServer?.kill('SIGINT');}
