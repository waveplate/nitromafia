import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:720}}),errors=[],requests=[];
page.on('pageerror',error=>errors.push(error.message));mkdirSync('test-results',{recursive:true});
await page.addInitScript(()=>{
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});
  // Keep the real station unchanged and make playback controls deterministic.
  HTMLMediaElement.prototype.play=function(){this.__playing=true;this.dispatchEvent(new Event('playing'));return Promise.resolve();};
  HTMLMediaElement.prototype.pause=function(){this.__playing=false;};HTMLMediaElement.prototype.load=function(){};
  Object.defineProperty(HTMLMediaElement.prototype,'paused',{get(){return !this.__playing;},configurable:true});
});
const song=(id,name)=>({track_id:id,track_name:name,artists:['Daft Punk'],track_duration_ms:180000,duration_ms:180000,position_ms:1000,status:'playing',listeners:1});
const first=song('1111111111111111111111','One More Time'),second=song('2222222222222222222222','<unsafe> song title');
let current=first,queue=[],failRequests=false;
await page.route('https://radio.example.test/**',async route=>{
  const url=new URL(route.request().url());requests.push({url:url.href,method:route.request().method()});
  if(failRequests){await route.abort('failed');return;}
  let body;
  if(url.pathname==='/np')body=current;
  else if(url.pathname==='/queue')body=queue;
  else if(url.pathname==='/search/track/10'){assert.equal(url.searchParams.get('q'),'Daft Punk');body=[first,second];}
  else if(url.pathname===`/queue/track/${first.track_id}`){queue.push(first);body={...first,status:'queued'};}
  else if(url.pathname===`/play/track/${second.track_id}`){current=second;body=second;}
  else {await route.abort('failed');return;}
  await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
});
const advance=async ticks=>{const start=await page.evaluate(()=>window.__freeplay.state()[36]);await page.waitForFunction(([start,ticks])=>window.__freeplay.state()[36]>=start+ticks,[start,ticks],{timeout:25000});};
try{
  await page.goto(process.env.TEST_URL||'http://localhost:5173',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__freeplay?.radio&&!document.querySelector('#start').disabled,null,{timeout:60000});
  const defaults=await page.evaluate(()=>window.__freeplay.graphics.config);
  assert.equal(defaults.preset,'quality');assert.equal(defaults.timeOfDay,'twilight');assert.equal(defaults.renderScale,1.25);assert.equal(defaults.antialias,'msaa4');assert.equal(defaults.reflections,true);assert.equal(defaults.carLighting,'full');
  assert.ok(await page.locator('#radio-panel').isHidden());assert.equal(requests.length,0,'music waits for the first user gesture');
  assert.equal(await page.evaluate(()=>window.__freeplay.radio.autoplayPending),true,'music is enabled by default');
  await page.click('#menu-settings');await page.selectOption('#graphics-preset','performance');await page.click('#resume');
  assert.ok(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback&&!window.__freeplay.radio.audio.paused),'the first interaction starts music with the widget hidden');
  assert.ok(await page.locator('#radio-panel').isHidden());
  await page.locator('#radio-mini').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#radio-mini-track').textContent==='One More Time');
  assert.match(await page.locator('#radio-mini-time').innerText(),/\/ 3:00/);await page.screenshot({path:'test-results/radio-mini-menu.png'});
  await page.click('#radio-mini-open');assert.ok(await page.locator('#radio-mini').isHidden(),'opening the full player hides the duplicate card');
  await page.waitForFunction(()=>document.querySelector('#radio-track').textContent==='One More Time');
  await page.locator('#radio-search').fill('Daft Punk');await page.locator('#radio-search').press('Enter');
  await page.waitForFunction(()=>document.querySelectorAll('#radio-search-results .radio-track-row').length===2);
  assert.equal(await page.locator('#radio-search-results script').count(),0,'track metadata stays text');
  await page.getByRole('button',{name:'Queue One More Time',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#radio-queue-count').textContent==='1');
  await page.click('#radio-tab-queue');assert.match(await page.locator('#radio-queue').innerText(),/One More Time/);
  await page.click('#radio-tab-search');await page.getByRole('button',{name:'Play <unsafe> song title',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#radio-track').textContent==='<unsafe> song title');
  assert.ok(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback&&!window.__freeplay.radio.audio.paused));
  assert.equal(await page.evaluate(()=>window.__freeplay.radio.audio.src),'https://radio.example.test/listen');
  assert.ok(requests.some(request=>request.url.endsWith(`/queue/track/${first.track_id}`)&&request.method==='GET'));
  assert.ok(requests.some(request=>request.url.endsWith(`/play/track/${second.track_id}`)&&request.method==='GET'));
  assert.ok(requests.every(request=>request.url.startsWith('https://radio.example.test/')),'every API call goes directly to the configured host');
  await page.locator('#radio-volume').evaluate(node=>{node.value='.15';node.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await page.evaluate(()=>window.__freeplay.radio.audio.volume),.15);
  await page.keyboard.press('m');assert.ok(await page.locator('#radio-panel').isHidden());
  assert.ok(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback&&!window.__freeplay.radio.audio.paused),'hiding the widget keeps music playing');
  assert.ok(await page.locator('#radio-mini').isVisible());
  await page.click('#start');await advance(30);await page.keyboard.press('m');
  assert.equal(await page.evaluate(()=>window.__freeplay.paused),true);assert.ok(await page.locator('#pause').isHidden(),'radio pauses practice without opening settings');
  const tick=await page.evaluate(()=>window.__freeplay.state()[36]);
  await page.locator('#radio-search').fill('wwasd');await page.waitForTimeout(800);
  assert.equal(await page.evaluate(()=>window.__freeplay.state()[36]),tick,'typing in the widget cannot move the car');
  await page.locator('#radio-search').press('Escape');assert.equal(await page.evaluate(()=>window.__freeplay.paused),false);await advance(15);
  await page.keyboard.press('Escape');await page.locator('#sound').uncheck();
  assert.equal(await page.evaluate(()=>window.__freeplay.sound.enabled),false);
  assert.ok(await page.evaluate(()=>!window.__freeplay.radio.audio.paused),'game sound mute is independent of radio audio');
  await page.locator('#sound').check();await page.click('#resume');
  await page.evaluate(()=>window.__freeplay.sound.ready);
  assert.equal(await page.evaluate(()=>window.__freeplay.sound.samples.buffers.size),11,'all downloaded effects decode');
  assert.ok(await page.evaluate(()=>window.__freeplay.sound.samples.buffers.get('goal').duration>5));
  await page.evaluate(()=>{
    const samples=window.__freeplay.sound.samples,play=samples.play.bind(samples);window.__sampleEvents=[];
    samples.play=(name,...args)=>{const played=play(name,...args);if(played)window.__sampleEvents.push(name);return played;};
  });
  await page.keyboard.down('w');await page.keyboard.down('b');await advance(60);await page.keyboard.up('w');await page.keyboard.up('b');await advance(20);
  assert.ok(await page.evaluate(()=>window.__sampleEvents.includes('boost-start')));assert.ok(await page.evaluate(()=>window.__sampleEvents.includes('boost-end')));
  assert.ok(await page.evaluate(()=>window.__freeplay.sound.generatedEngine.ready),'the generator worklet is the primary engine');
  assert.ok(await page.evaluate(()=>window.__freeplay.sound.generatedEngine.rpm>850),'driving raises the generated RPM');
  assert.ok(await page.evaluate(()=>window.__freeplay.sound.samples.loops['engine-drive'].gain.gain.value<.001),'recorded motor loops are silent while the generator runs');
  await page.evaluate(()=>window.__freeplay.sim._sim_ball(0,5100,100,0,1400,0));
  await page.waitForFunction(()=>window.__sampleEvents.includes('goal'),null,{timeout:15000});
  await page.keyboard.press('m');await page.screenshot({path:'test-results/radio-desktop.png'});
  failRequests=true;await page.locator('#radio-search').fill('Daft Punk');await page.locator('#radio-search').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#radio-notice').textContent.includes('CORS'));
  await page.click('#radio-listen');assert.equal(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback),false);
  assert.ok(await page.locator('#radio-mini').isHidden(),'paused music has no now-playing card');
  assert.equal(await page.evaluate(()=>window.__freeplay.radio.audio.getAttribute('src')),null,'pause releases the live connection');
  await page.setViewportSize({width:430,height:932});const bounds=await page.locator('#radio-panel').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=430&&bounds.y>=0);
  await page.screenshot({path:'test-results/radio-mobile.png'});
  await page.click('#radio-close');await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__freeplay?.radio);
  assert.equal(await page.evaluate(()=>window.__freeplay.radio.audio.volume),.15);assert.equal(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback),false);
  await page.click('#menu-settings');assert.equal(await page.evaluate(()=>window.__freeplay.radio.wantedPlayback),false,'explicit Pause persists and is not undone by the next gesture');await page.click('#resume');
  assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.preset),'performance','explicit graphics choices survive reload');
  assert.deepEqual(errors,[]);
  console.log('Radio/audio checks passed: Quality/Twilight defaults, direct API search/play/queue, safe metadata, persistent volume, show/hide and playback, practice/input isolation, independent mute, CORS error UI, mobile layout, eleven decoded Rocket League effects, engine/boost and actual goal sample. Station mutations used mocked responses.');
}catch(error){await page.screenshot({path:'test-results/radio-failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();}
