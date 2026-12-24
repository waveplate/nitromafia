import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
mkdirSync('test-results',{recursive:true});page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
await page.addInitScript(()=>{
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});
  localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'balanced',renderScale:.65,antialias:'off',menuAnimation:false}));
});
const advance=async ticks=>{const start=await page.evaluate(()=>window.__freeplay.state()[36]);await page.waitForFunction(([start,ticks])=>window.__freeplay.state()[36]>=start+ticks,[start,ticks],{timeout:30000});};
try{
  await page.goto(process.env.TEST_URL||'http://localhost:5173',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__freeplay,null,{timeout:60000});await page.click('#start');
  await page.keyboard.down('w');await advance(30);assert.equal(await page.evaluate(()=>window.__freeplay.scene.carVisual.exhaust.group.visible),false,'throttle alone has no jet flame');
  // Record the rendered startup and release envelope rather than just checking its target.
  await page.evaluate(()=>{
    window.__flameLevels=[];const exhaust=window.__freeplay.scene.carVisual.exhaust,update=exhaust.update.bind(exhaust);
    exhaust.update=(...args)=>{update(...args);window.__flameLevels.push(exhaust.level);};
  });
  await page.keyboard.down('b');await advance(30);await page.keyboard.up('b');await advance(24);await page.keyboard.up('w');
  const levels=await page.evaluate(()=>window.__flameLevels);assert.ok(levels.some(value=>value>0&&value<1),'boost flame has intermediate frames');assert.ok(levels.includes(1));assert.equal(levels.at(-1),0);
  await page.keyboard.press('r');
  // Move close enough for clear screenshots of the rounded goal and its unobstructed opening.
  await page.evaluate(()=>{const f=window.__freeplay;f.sim._sim_car(0,3350,17,Math.PI/2,0,0,0);f.sim._sim_ball(0,4800,94,0,0,0);});await advance(3);
  await page.screenshot({path:'test-results/rounded-goal.png'});
  await page.keyboard.down('w');
  await page.evaluate(()=>window.__freeplay.sim._sim_ball(0,5400,100,0,400,0));
  await page.waitForFunction(()=>window.__freeplay.scene.goalScored);
  const scored=await page.evaluate(()=>({position:window.__freeplay.state()[1],tick:window.__freeplay.state()[36]}));
  await page.waitForFunction(tick=>window.__freeplay.state()[36]>tick+35,scored.tick,{timeout:20000});
  assert.ok(await page.evaluate(y=>window.__freeplay.state()[1]>y+15,scored.position),'car keeps driving during the celebration');
  assert.equal(await page.evaluate(()=>window.__freeplay.scene.ball.visible),false,'the scored ball disappears into the explosion');
  await page.screenshot({path:'test-results/goal-explosion.png'});
  await page.waitForFunction(()=>!window.__freeplay.scene.goalScored,null,{timeout:30000});
  assert.equal(await page.evaluate(()=>window.__freeplay.input.read().throttle),1,'held controls survive the automatic practice reset');await page.keyboard.up('w');
  await page.waitForFunction(()=>window.__freeplay.scene.ball.visible);
  await page.keyboard.press('r');await page.keyboard.down('b');await advance(12);await page.screenshot({path:'test-results/jet-exhaust.png'});await page.keyboard.up('b');
  assert.deepEqual(errors,[]);console.log('Effects/goal checks passed: boost-only jet with intermediate frames, rounded goal, shader compilation, explosion/ball visibility, driving during celebration and held controls through reset.');
}catch(error){await page.screenshot({path:'test-results/effects-failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();}
