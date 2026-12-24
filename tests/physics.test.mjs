import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import createPhysics from '../public/physics/rocketsim.js';

const sim=await createPhysics({wasmBinary:readFileSync(new URL('../public/physics/nitromafia_physics.wasm',import.meta.url)),print:()=>{}});
sim._sim_init();
const state=()=>{const pointer=sim._sim_state()/4;return Array.from(sim.HEAPF32.slice(pointer,pointer+256));};
const step=(ticks,controls={})=>{const {throttle=0,steer=0,pitch=0,yaw=0,roll=0,jump=0,boost=0,slide=0,unlimited=0}=controls;sim._sim_step(throttle,steer,pitch,yaw,roll,jump,boost,slide,ticks,unlimited);return state();};
const speed=s=>Math.hypot(s[12],s[13],s[14]);
test('standard arena has 34 boost pads, six full boost pads, and stable ground contact',()=>{
  sim._sim_reset();const s=step(240);assert.equal(s[40],34);assert.equal(Array.from({length:34},(_,i)=>s[48+i*6+4]).filter(Boolean).length,6);
  assert.ok(Math.abs(s[2]-17)<1);assert.equal(s[16],1);assert.ok(Math.abs(s[22]-91.25)<3);
});
test('throttle and boost use RocketSim speed limits and consume boost',()=>{
  sim._sim_reset();sim._sim_car(1500,-3500,17,Math.PI/2,0,0,0);
  const throttle=step(360,{throttle:1});assert.ok(speed(throttle)>1350&&speed(throttle)<1450,`throttle ${speed(throttle)}`);
  sim._sim_reset();sim._sim_car(1500,-3500,17,Math.PI/2,0,0,0);
  const boosting=step(240,{throttle:1,boost:1});assert.ok(speed(boosting)>2200&&speed(boosting)<=2301,`boost ${speed(boosting)}`);assert.ok(boosting[15]<40);
});
test('unlimited boost retains fuel and a second press performs a directional flip',()=>{
  sim._sim_reset();const boosted=step(60,{boost:1,unlimited:1});assert.ok(boosted[15]>99);
  sim._sim_reset();const jumping=step(18,{jump:1});assert.ok(jumping[2]>50);assert.equal(jumping[16],0);
  step(2);const flip=step(8,{jump:1,pitch:-1});assert.equal(flip[39],1);assert.equal(flip[17],0);assert.ok(flip[13]>200);
});
test('holding jump gives additional height and neutral double jump works',()=>{
  sim._sim_reset();step(1,{jump:1});const tap=step(25);
  sim._sim_reset();const hold=step(26,{jump:1});assert.ok(hold[2]>tap[2]+20,`held ${hold[2]}, tap ${tap[2]}`);
  step(2);const before=state()[2];const double=step(12,{jump:1});assert.ok(double[2]>before+30);assert.equal(double[17],0);
});
test('ball bounces off the floor, side wall, and backboard',()=>{
  sim._sim_reset();sim._sim_ball(0,1500,150,0,0,-1000);const floor=step(15);assert.ok(floor[34]>200,`floor vz ${floor[34]}`);
  sim._sim_ball(3700,1500,800,1500,0,0);const wall=step(50);assert.ok(wall[32]<-300,`wall vx ${wall[32]}`);assert.ok(wall[20]<4000);
  sim._sim_ball(0,4800,1100,0,1400,0);const board=step(55);assert.ok(board[33]<-300,`backboard vy ${board[33]}`);
});
test('the car can climb the curved wall and ball crosses the goal line',()=>{
  sim._sim_reset();sim._sim_car(3200,1800,17,0,1200,0,0);const wall=step(100,{throttle:1,boost:1,unlimited:1});assert.ok(wall[2]>200,`wall driving height ${wall[2]}`);
  sim._sim_ball(0,5000,100,0,1500,0);const goal=step(40);assert.equal(goal[35],1);assert.ok(goal[21]>5210);
});
test('car contact transfers momentum to the ball and a boost pad refills',()=>{
  sim._sim_reset();sim._sim_car(0,-650,17,Math.PI/2,0,1200,0);const hit=step(65,{throttle:1});assert.ok(hit[21]>100);assert.ok(hit[33]>500);assert.ok(hit[37]>0);
  sim._sim_reset();sim._sim_car(1500,0,500,0,0,0,0);step(120,{boost:1});const used=state()[15];assert.ok(used<90);
  const s=state();let pad=0;for(let i=0;i<s[40];i++)if(s[48+i*6+4]){pad=i;break;}
  const o=48+pad*6;sim._sim_car(s[o],s[o+1],17,0,0,0,0);const picked=step(3,{boost:1});assert.ok(picked[15]>99);assert.equal(picked[o+3],0);
});
test('6000 mixed-input ticks remain finite and inside arena bounds',()=>{
  sim._sim_reset();
  for(let i=0;i<300;i++){
    const s=step(20,{throttle:1,steer:Math.sin(i*.31),pitch:Math.sin(i*.4),yaw:Math.cos(i*.2),roll:Math.sin(i*.18),boost:+(i%4===0),jump:+(i%17===0),slide:+(i%7===0),unlimited:1});
    assert.ok(s.every(Number.isFinite));assert.ok(Math.abs(s[0])<4300);assert.ok(Math.abs(s[1])<6300);assert.ok(s[2]>-50&&s[2]<2200);
  }
});
