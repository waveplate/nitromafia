import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RelativeMouse} from '../src/mouse-steering.js';
import {defaultControls} from '../src/input.js';

test('relative motion responds immediately, including small movements and reversals',()=>{
  const config=defaultControls('mouse'),mouse=new RelativeMouse();mouse.reset(0);mouse.move(2,0,0,config);
  assert.ok(mouse.value(mouse.x,config)>.05,'small movement has no centre deadzone or smoothing delay');
  mouse.move(-2,0,1,config);assert.equal(mouse.value(mouse.x,config),0,'opposite motion cancels immediately');
  mouse.move(0,-20,2,config);assert.ok(mouse.value(mouse.y,config)<-.3);
});
test('mouse polling frequency does not change accumulated steering',()=>{
  const config=defaultControls('mouse'),one=new RelativeMouse(),many=new RelativeMouse();one.reset(0);many.reset(0);
  one.move(40,0,20,config);for(let i=0;i<20;i++)many.move(2,0,i+1,config);
  assert.ok(Math.abs(one.x-many.x)<1e-12);
});
test('stopping returns exactly to neutral independently of render frame rate',()=>{
  const config=defaultControls('mouse');
  for(const fps of [30,60,144]){
    const mouse=new RelativeMouse();mouse.reset(0);mouse.move(80,0,0,config);
    for(let now=0;now<114;now+=1000/fps)mouse.advance(now,config);
    mouse.advance(115,config);assert.equal(mouse.x,0,`${fps} FPS returns to neutral`);
  }
});
test('high sensitivity and configurable curves remain bounded',()=>{
  const config={...defaultControls('mouse'),mouseSensitivity:30},mouse=new RelativeMouse();mouse.reset(0);mouse.move(4,0,0,config);
  assert.equal(mouse.value(mouse.x,config),1);mouse.move(-1000,1000,1,config);assert.equal(mouse.x,-1);assert.equal(mouse.y,1);
  assert.equal(mouse.value(.5,{...config,mouseResponse:1}),.5);
  assert.ok(mouse.value(.5,{...config,mouseResponse:.75})>.5);
});
test('default keyboard and mouse bindings are independent',()=>{
  const config=defaultControls();assert.deepEqual(config.keys.jump,['Space']);assert.deepEqual(config.mouseButtons.jump,['Mouse2']);
  config.mouseButtons.jump[0]='Mouse4';assert.deepEqual(config.keys.jump,['Space']);
});
