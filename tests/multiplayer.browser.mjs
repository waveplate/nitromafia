import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';

const url=process.env.TEST_URL||'http://localhost:5173';
const serverUrl=process.env.MATCH_SERVER||'http://127.0.0.1:4434';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const health=async()=>{try{return await (await fetch(`${serverUrl}/health`,{signal:AbortSignal.timeout(1000)})).json();}catch{return null;}};
async function waitHealth(predicate,timeout=15000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){const value=await health();if(value&&predicate(value))return value;await delay(100);}
  throw new Error('Matchmaking server health did not reach the expected state.');
}
let ownedServer,browser;
const pages=[],errors=[];
mkdirSync('test-results',{recursive:true});
try{
  if(!await health()){
    ownedServer=spawn('cargo',['run','--release','--manifest-path','server/Cargo.toml'],{stdio:['ignore','ignore','inherit']});
    await waitHealth(value=>value.ok,180000);
  }
  await waitHealth(value=>value.players===0&&value.matches===0);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  for(let i=0;i<2;i++){
    const context=await browser.newContext({viewport:{width:800,height:600}});
    await context.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]}));
    await context.addInitScript(()=>localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'performance',renderScale:.5,frameLimit:30,menuAnimation:false,fenceDetail:false,scenery:false,effects:false})));
    const page=await context.newPage();pages.push(page);page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__freeplay&&!document.querySelector('#menu-match').disabled,null,{timeout:45000});
    await page.evaluate(()=>{
      window.__serverHistory={};
      window.__freeplay.network.addEventListener('snapshot',({detail:s})=>{
        window.__serverHistory[s.tick]={own:Array.from(s.state.slice(0,20)),other:Array.from(s.opponent.slice(0,20)),ball:Array.from(s.state.slice(20,35))};
        const keys=Object.keys(window.__serverHistory);if(keys.length>1200)delete window.__serverHistory[keys[0]];
      });
    });
  }
  const [blue,orange]=pages;
  await blue.waitForFunction(()=>document.querySelector('#online-badge').textContent==='0 online',null,{timeout:15000});
  assert.equal(await blue.evaluate(()=>window.__freeplay.started),false,'menu visitors are not counted online');
  const legacy=await blue.evaluate(async()=>{const {identity}=await import('/src/player-identity.js');return(await fetch('/api/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:identity.token})})).json();});
  assert.equal(legacy.online,0,'old menu heartbeats cannot increase the count');
  await blue.click('#menu-match');
  await blue.click('[data-queue="1v1"]');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued',null,{timeout:15000});
  assert.equal((await health()).queued['1v1'],1);
  assert.equal((await(await fetch(`${serverUrl}/api/lobby`)).json()).online,1,'queued players are counted');
  assert.equal(await blue.evaluate(()=>window.__freeplay.started),false,'players can queue without playing');
  await blue.click('#online-practice');
  assert.equal(await blue.evaluate(()=>window.__freeplay.started),true,'practice is optional while queued');
  await blue.click('.queue-lobby');
  await blue.click('#online-practice');
  assert.equal(await blue.evaluate(()=>window.__freeplay.started),false,'players can return to waiting without requeueing');
  assert.equal((await health()).queued['1v1'],1);
  await blue.click('#online-cancel');
  await blue.keyboard.press('Escape');
  await waitHealth(value=>value.queued['1v1']===0&&value.players===0);
  await blue.waitForFunction(()=>document.querySelector('#online-badge').textContent==='0 online');
  assert.ok(await blue.locator('#matchmaking').isHidden(),'cancel removes the waiting player');

  await blue.click('#menu-match');
  await blue.click('[data-queue="1v1"]');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');
  await orange.click('#menu-match');
  await orange.click('[data-queue="1v1"]');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.started&&window.__freeplay.network.latest,null,{timeout:20000});
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.team),0);
  assert.equal(await orange.evaluate(()=>window.__freeplay.network.team),1);
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.matchId),await orange.evaluate(()=>window.__freeplay.network.matchId));
  assert.equal((await (await fetch(`${serverUrl}/api/lobby`)).json()).online,2,'only active participants count');
  for(const page of pages){
    assert.ok(await page.locator('#match-score').isVisible());
    assert.ok(await page.locator('.practice-tools').isHidden());
    assert.ok(await page.evaluate(()=>window.__freeplay.scene.opponentVisual.car.visible));
    assert.ok(await page.evaluate(()=>window.__freeplay.scene.carVisual.car.visible));
    assert.equal(await page.evaluate(()=>window.__freeplay.network.latest.state[40]),34,'the shared state preserves the boost pad layout');
  }
  await blue.waitForFunction(()=>window.__freeplay.network.latest.phase===1,null,{timeout:15000});
  assert.equal(await orange.evaluate(()=>window.__freeplay.paused),false,'a background browser does not open Pause');
  await blue.bringToFront();
  if(await blue.locator('#pause').isVisible())await blue.click('#resume');
  await blue.keyboard.down('w');await blue.keyboard.down('b');
  await blue.waitForFunction(()=>window.__freeplay.network.latest.state[1]>-3900,null,{timeout:15000});
  await blue.keyboard.up('w');await blue.keyboard.up('b');
  assert.ok(await blue.evaluate(()=>window.__freeplay.network.latest.ack>10),'server acknowledges sequenced input datagrams');
  assert.ok(await blue.evaluate(()=>window.__freeplay.network.latest.state[15]<33),'online boost uses normal consumption');
  const histories=await Promise.all(pages.map(page=>page.evaluate(()=>window.__serverHistory)));
  const shared=Object.keys(histories[0]).filter(tick=>histories[1][tick]);assert.ok(shared.length>10,'both players receive matching server ticks');
  for(const tick of shared){
    assert.deepEqual(histories[0][tick].own,histories[1][tick].other);
    assert.deepEqual(histories[0][tick].other,histories[1][tick].own);
    assert.deepEqual(histories[0][tick].ball,histories[1][tick].ball);
  }
  await blue.keyboard.press('Escape');
  assert.ok(await blue.locator('#unlimited').isDisabled());assert.ok(await blue.locator('#time-scale').isDisabled());assert.ok(await blue.locator('#reset-button').isHidden());
  const tick=await blue.evaluate(()=>window.__freeplay.network.latest.tick);
  await blue.waitForFunction(tick=>window.__freeplay.network.latest.tick>tick+60,tick);
  await blue.click('#resume');
  // Text chat shares the reliable command stream with quick chat and never drives the car.
  await blue.keyboard.down('w');
  await blue.keyboard.press('Enter');
  await blue.waitForFunction(()=>!document.querySelector('#text-chat').hidden);
  assert.equal(await blue.evaluate(()=>window.__freeplay.input.enabled),false);
  await blue.locator('#text-chat input').fill('<b>Hello 🏎</b>');
  await blue.keyboard.press('Enter');
  for(const page of pages)await page.waitForFunction(()=>document.querySelector('#quick-chat-log').textContent.includes('<b>Hello 🏎</b>'));
  assert.equal(await orange.locator('#quick-chat-log b').count(),0,'chat renders as text');
  await blue.keyboard.up('w');
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.controls.throttle),0,'typing releases held driving input');
  await blue.evaluate(()=>window.__freeplay.network.sendQuickChat(0));
  await orange.waitForFunction(()=>document.querySelector('#quick-chat-log').childElementCount>=2);
  await blue.keyboard.press('KeyY');
  await blue.locator('#text-chat input').fill('Team secret');
  await blue.keyboard.press('Enter');
  await blue.waitForFunction(()=>document.querySelector('#quick-chat-log').textContent.includes('Team secret'));
  await delay(250);
  assert.ok(!(await orange.locator('#quick-chat-log').innerText()).includes('Team secret'),'team text is hidden from opponents');
  await blue.keyboard.press('Enter');
  await blue.keyboard.press('Escape');
  assert.ok(await blue.locator('#text-chat').isHidden(),'Escape closes chat without pausing');
  assert.ok(await blue.locator('#pause').isHidden());
  for(let i=0;i<pages.length;i++)await pages[i].screenshot({path:`test-results/multiplayer-${i}.png`});

  // Leaving awards the other player the match, releases the slot, and permits requeueing.
  await orange.bringToFront();
  if(!await orange.locator('#pause').isVisible())await orange.keyboard.press('Escape');
  await orange.click('#return-menu');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='ended',null,{timeout:15000});
  assert.equal((await(await fetch(`${serverUrl}/api/lobby`)).json()).online,0,'the result screen is no longer online participation');
  assert.equal(await blue.locator('#match-result-title').innerText(),'VICTORY');
  assert.match(await blue.locator('#match-result-detail').innerText(),/opponent left/i);
  await blue.click('#match-again');
  await blue.click('[data-queue="1v1"]');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued',null,{timeout:15000});
  await blue.click('#online-cancel');
  await waitHealth(value=>value.players===0&&value.queued['1v1']===0&&value.matches===0);

  // Public names survive a completed match, including URL-sensitive characters.
  const roomName='Nitro & Café / #'+Date.now().toString(36);
  await blue.fill('#online-room-name',roomName);
  await blue.click('#online-create button');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');
  assert.equal(await blue.evaluate(()=>window.__freeplay.network.room),roomName);
  const duplicate=await blue.evaluate(async name=>{const {identity}=await import('/src/player-identity.js');return (await fetch('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:identity.token,name})})).status;},roomName);
  assert.equal(duplicate,400,'duplicate public names cannot replace an existing room');
  await orange.click('#menu-match');
  await orange.fill('#online-room-code',roomName);
  await orange.click('#online-join button');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.started&&window.__freeplay.gameMode==='online'&&window.__freeplay.network.status==='matched'&&window.__freeplay.network.latest);
  await orange.bringToFront();
  if(await orange.locator('#pause').isHidden())await orange.evaluate(()=>window.__freeplay.action('pause'));
  await orange.click('#return-menu');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='ended');
  await waitHealth(value=>value.matches===0&&value.players===0);
  let room=await (await fetch(`${serverUrl}/api/rooms/${encodeURIComponent(roomName)}`)).json();
  assert.equal(room.id,roomName);assert.deepEqual(room.players,[],'public room reopens empty');
  await blue.click('#match-exit');
  await blue.click('#menu-match');
  await blue.fill('#online-room-code',new URL(`/?room=${encodeURIComponent(roomName)}`,url).href);
  await blue.click('#online-join button');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');
  await blue.click('#online-cancel');
  await waitHealth(value=>value.players===0);
  assert.equal((await fetch(`${serverUrl}/api/rooms/${encodeURIComponent(roomName)}`)).status,200,'public room survives an empty lobby');
  // Private codes are opaque and are removed after their single match.
  await blue.fill('#online-room-name','Secret room');await blue.check('#online-room-private');
  await blue.click('#online-create button');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');
  const privateCode=await blue.evaluate(()=>window.__freeplay.network.room);
  assert.match(privateCode,/^[a-f0-9]{10}$/);
  assert.ok(!(await (await fetch(`${serverUrl}/api/lobby`)).json()).rooms.some(r=>r.id===privateCode));
  await orange.click('#menu-match');await orange.fill('#online-room-code',privateCode);await orange.click('#online-join button');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.started&&window.__freeplay.gameMode==='online'&&window.__freeplay.network.status==='matched'&&window.__freeplay.network.latest);
  await orange.bringToFront();
  if(await orange.locator('#pause').isHidden())await orange.evaluate(()=>window.__freeplay.action('pause'));
  await orange.click('#return-menu');
  await blue.waitForFunction(()=>window.__freeplay.network.status==='ended');
  await waitHealth(value=>value.matches===0&&value.players===0);
  assert.equal((await fetch(`${serverUrl}/api/rooms/${privateCode}`)).status,400,'private invite expires after one match');
  // Four transport clients check that team messages reach a teammate, never either opponent.
  const teamClients=[];
  for(let i=0;i<4;i++){
    const context=await browser.newContext(),page=await context.newPage();teamClients.push(page);
    await page.goto(url+'/favicon.svg');
    await page.evaluate(async()=>{
      const {Multiplayer}=await import('/src/multiplayer.js');window.chatEvents=[];
      window.client=new Multiplayer(new Float32Array(256));window.client.addEventListener('chat',event=>window.chatEvents.push(event.detail));
      await window.client.connect({mode:'2v2'});
    });
    await page.waitForFunction(()=>['queued','matched','error'].includes(window.client.status));
    assert.notEqual(await page.evaluate(()=>window.client.status),'error','2v2 transport client connects');
  }
  for(const page of teamClients)await page.waitForFunction(()=>window.client.status==='matched'&&window.client.latest);
  await teamClients[0].evaluate(()=>window.client.sendTextChat('Only blue teammates',true));
  for(const i of [0,2])await teamClients[i].waitForFunction(()=>window.chatEvents.some(e=>e.message==='Only blue teammates'&&e.teamOnly));
  await teamClients[0].evaluate(()=>window.client.sendTextChat('Everyone in 2v2'));
  for(const page of teamClients)await page.waitForFunction(()=>window.chatEvents.some(e=>e.message==='Everyone in 2v2'));
  for(const i of [1,3])assert.ok(!(await teamClients[i].evaluate(()=>window.chatEvents)).some(e=>e.message==='Only blue teammates'));
  // Shared quick/text rate limiting allows four messages in a rolling four-second window.
  await teamClients[0].evaluate(()=>{window.notices=[];window.client.addEventListener('notice',e=>window.notices.push(e.detail.message));for(let i=0;i<3;i++)window.client.sendTextChat('Burst '+i);});
  await teamClients[0].waitForFunction(()=>window.notices.some(message=>message.includes('wait a moment')));
  for(const page of teamClients)await page.close();
  await waitHealth(value=>value.matches===0&&value.players===0);
  assert.deepEqual(errors,[]);
  console.log(`Online passed: participant-only counts, wait/practice switching, queue/cancel/requeue, ${shared.length} identical snapshots, driving, text/quick chat, 2v2 team privacy and rate limits, public room reuse and private invite expiry.`);
}catch(error){
  for(let i=0;i<pages.length;i++){
    console.error(`Client ${i}:`,await pages[i].evaluate(()=>({status:window.__freeplay?.network.status,team:window.__freeplay?.network.team,tick:window.__freeplay?.network.latest?.tick,phase:window.__freeplay?.network.latest?.phase,position:window.__freeplay?.state().slice(0,3),error:document.querySelector('#matchmaking-detail')?.textContent})).catch(()=>({})));
    await pages[i].screenshot({path:`test-results/multiplayer-failure-${i}.png`}).catch(()=>{});
  }
  throw error;
}finally{
  await browser?.close();ownedServer?.kill('SIGINT');
}
