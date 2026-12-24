import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:1.5}),errors=[];
await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]}));
page.on('pageerror',error=>errors.push(error.message));mkdirSync('test-results',{recursive:true});
const tap=async(index,condition)=>{
  await page.evaluate(index=>window.__rawPad.buttons[index]={pressed:true,value:1},index);
  if(condition)await page.waitForFunction(condition,null,{timeout:15000});else await page.waitForTimeout(250);
  await page.evaluate(index=>window.__rawPad.buttons[index]={pressed:false,value:0},index);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
};
const stats=()=>page.evaluate(()=>{
  const scene=window.__freeplay.scene;scene.render(0,1,{started:true,ballCam:true,snap:true,time:0});
  const materials=[];scene.carVisual.car.traverse(node=>{if(node.userData.fullMaterial)materials.push(node.material.type);});
  return {calls:scene.renderer.info.render.calls,triangles:scene.renderer.info.render.triangles,ratio:scene.renderer.getPixelRatio(),width:scene.renderer.domElement.width,height:scene.renderer.domElement.height,reflections:!!scene.scene.environment,fence:scene.fenceMaterial.userData.detail.value,materials,collision:scene.collision.length,antialias:scene.antialias.mode,samples:scene.antialias.composer?.renderTarget1.samples||0,aaWidth:scene.antialias.composer?.renderTarget1.width,lighting:scene.skyEnvironment.theme};
});
try{
  await page.goto(process.env.TEST_URL||'http://localhost:5173',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__freeplay&&!document.querySelector('#start').disabled,null,{timeout:45000});
  const defaults=await page.evaluate(()=>window.__freeplay.graphics.config);
  assert.equal(defaults.preset,'quality');assert.equal(defaults.timeOfDay,'twilight');assert.equal(defaults.antialias,'msaa4');assert.equal(defaults.renderScale,1.25);assert.equal(defaults.carLighting,'full');assert.equal(defaults.reflections,true);
  assert.equal(await page.locator('#preview-goal').count(),0);
  assert.equal(await page.evaluate(()=>window.__freeplay.input.config.mode),'keyboard');
  await page.waitForFunction(()=>/^\d+$/.test(document.querySelector('#fps').textContent));
  assert.ok(await page.locator('#performance-hud').isVisible(),'FPS is visible before starting');
  assert.ok(await page.locator('#fps').evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=27),'FPS uses prominent text');
  const cellwall=await page.evaluate(()=>{
    const wall=window.__freeplay.consoleMenu.cellwall,position=wall.mesh.position.toArray(),color=wall.material.color.getHex(),angle=wall.mesh.rotation.y;
    for(let i=0;i<1800;i++)wall.update(1/30,true);
    const moved=wall.mesh.rotation.y-angle,stableColor=wall.material.color.getHex()===color,stablePosition=wall.mesh.position.toArray().every((value,index)=>value===position[index]);
    const beforeFreeze=wall.mesh.rotation.y;wall.update(30,false);const frozen=wall.mesh.rotation.y===beforeFreeze;wall.mesh.rotation.y=angle;
    return {moved,stableColor,stablePosition,frozen};
  });
  assert.ok(Math.abs(cellwall.moved-.72)<.00001);assert.ok(cellwall.stableColor&&cellwall.stablePosition,'a minute of animation has no flashes or camera jolts');assert.ok(cellwall.frozen);
  await page.click('#menu-settings');await page.selectOption('#graphics-preset','balanced');await page.selectOption('#time-of-day','day');await page.click('#resume');await page.locator('#start').focus();
  const balanced=await stats();assert.equal(balanced.ratio,1.0625);assert.ok(balanced.calls<90,`batched scene: ${balanced.calls} draw calls`);
  assert.ok(balanced.materials.every(type=>type==='MeshLambertMaterial'));assert.equal(balanced.reflections,false);
  assert.equal(balanced.antialias,'fxaa');assert.equal(balanced.aaWidth,balanced.width,'FXAA resolution matches the actual drawing buffer');
  await page.evaluate(()=>{
    window.__rawPad={id:'Generic USB joystick',index:3,connected:true,mapping:'',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[null,null,null,window.__rawPad]});
  });
  await tap(13,()=>document.querySelector('#menu-match').classList.contains('selected'));
  await tap(13,()=>document.querySelector('#menu-controls').classList.contains('selected'));
  await tap(0,()=>!document.querySelector('#bindings').classList.contains('hidden'));
  await tap(1,()=>document.querySelector('#bindings').classList.contains('hidden'));
  await tap(13,()=>document.querySelector('#menu-settings').classList.contains('selected'));
  await tap(0,()=>!document.querySelector('#pause').classList.contains('hidden'));
  await page.locator('#unlimited').focus();const checked=await page.locator('#unlimited').isChecked();
  await page.evaluate(checked=>window.__previousUnlimited=checked,checked);
  await tap(0,()=>document.querySelector('#unlimited').checked!==window.__previousUnlimited);
  assert.equal(await page.locator('#unlimited').isChecked(),!checked);
  await page.selectOption('#graphics-preset','quality');
  const quality=await stats();assert.equal(quality.reflections,true);assert.ok(quality.materials.every(type=>type==='MeshPhysicalMaterial'||type==='MeshStandardMaterial'));assert.equal(quality.ratio,1.5625);
  assert.equal(quality.antialias,'msaa4');assert.ok(quality.samples>=2,'quality enables multisampled geometry');
  await page.selectOption('#time-of-day','twilight');
  assert.equal((await stats()).lighting,'twilight');assert.equal(await page.locator('#graphics-preset').inputValue(),'quality','lighting is independent of the quality preset');
  await page.selectOption('#graphics-preset','performance');
  const performance=await stats();assert.equal(performance.ratio,.8125);assert.equal(performance.fence,false);assert.equal(performance.collision,balanced.collision,'graphics preserve the collision arena');
  assert.equal(performance.antialias,'off');assert.equal(performance.lighting,'twilight','performance keeps the selected time of day');
  await page.locator('#render-scale').focus();await tap(15,()=>window.__freeplay.graphics.config.renderScale===.7);
  assert.equal(await page.locator('#render-scale-value').innerText(),'70%');
  await tap(1,()=>document.querySelector('#pause').classList.contains('hidden'));
  await tap(13,()=>document.querySelector('#menu-credits').classList.contains('selected'));
  await tap(0,()=>!document.querySelector('#credits').classList.contains('hidden'));
  await tap(1,()=>document.querySelector('#credits').classList.contains('hidden'));
  assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.menuAnimation),false,'controller navigation continues with static menu rendering');
  await page.click('#start');
  await page.waitForFunction(()=>window.__freeplay.state()[36]>120,null,{timeout:20000});
  assert.ok(await page.locator('#performance-hud').isVisible(),'FPS is visible during gameplay');
  await page.screenshot({path:'test-results/performance-settings.png'});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__freeplay&&!document.querySelector('#start').disabled,null,{timeout:45000});
  assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.renderScale),.7);assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.menuAnimation),false);
  assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.timeOfDay),'twilight');assert.equal(await page.evaluate(()=>window.__freeplay.graphics.config.antialias),'off');
  // Migrate the old implicit mouse default without losing custom bindings.
  await page.evaluate(()=>localStorage.setItem('nitromafia-controls-v1',JSON.stringify({mode:'mouse',keys:{jump:['KeyJ']}})));
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__freeplay);
  assert.equal(await page.evaluate(()=>window.__freeplay.input.config.mode),'keyboard');
  assert.equal(await page.evaluate(()=>window.__freeplay.input.config.keys.jump[0]),'KeyJ');
  await page.setViewportSize({width:430,height:932});
  assert.ok(await page.locator('#performance-hud').isVisible(),'FPS remains visible on phones');
  assert.equal(await page.locator('#hud').evaluate(node=>getComputedStyle(node).visibility),'hidden','gameplay HUD stays hidden behind the menu');
  assert.deepEqual(errors,[]);
  console.log(`Performance/controller checks passed: cellwall without glitches, prominent FPS, FXAA/MSAA/off, twilight, keyboard default/migration, raw USB gamepad menus, presets, render scale, persistence, unchanged collision arena. Balanced ${balanced.calls} draw calls / ${balanced.width}×${balanced.height}; Performance ${performance.calls} / ${performance.width}×${performance.height}.`);
}catch(error){await page.screenshot({path:'test-results/performance-failure.png'}).catch(()=>{});throw error;}
finally{await browser.close();}
