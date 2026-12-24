import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotClock } from '../src/snapshot-clock.js';
import { ClientPrediction } from '../src/client-prediction.js';

test('jitter, packet bunching and losses cannot run the render clock backwards',()=>{
  const clock=new SnapshotClock(),packets=[];
  for(let tick=0;tick<=1200;tick+=2){
    if(tick%46===12)continue;
    const delay=tick%70===0?65:(tick*17%31);packets.push({tick,arrival:tick/ .12+40+delay});
  }
  packets.sort((a,b)=>a.arrival-b.arrival);let received=-1,last=-Infinity,backwards=0,stationary=0,samples=0;
  for(let now=0;now<10000;now+=1000/144){
    while(packets.length&&packets[0].arrival<=now){const packet=packets.shift();if(packet.tick>received){received=packet.tick;clock.observe(packet);}}
    if(received<0)continue;
    const target=clock.sample(now,received);if(target<last-1e-8)backwards++;if(target===last)stationary++;last=target;samples++;
  }
  assert.equal(backwards,0);assert.ok(stationary<samples*.01,`${stationary} of ${samples} frames stalled`);assert.ok(clock.delay>=55&&clock.delay<=140);
});

test('a stalled connection has bounded extrapolation and resumes smoothly',()=>{
  const clock=new SnapshotClock();clock.observe({tick:100,arrival:1000});let previous=-Infinity;
  for(let now=1000;now<1600;now+=10){const target=clock.sample(now,100);assert.ok(target>=previous);assert.ok(target<=112);previous=target;}
  clock.observe({tick:172,arrival:1600});assert.ok(clock.sample(1610,172)>=previous);
});

test('returning from a suspended tab catches up without replaying old seconds',()=>{
  const clock=new SnapshotClock();clock.observe({tick:100,arrival:1000});const before=clock.sample(1000,100);
  clock.observe({tick:340,arrival:3000});const resumed=clock.sample(3000,340);assert.ok(resumed>=before);assert.ok(resumed>=320&&resumed<=352);
});

test('fresh snapshots retain linear and angular interpolation without replay ticks',()=>{
  const heap=new Float32Array(1024),state=heap.subarray(512,768),other=heap.subarray(800,824);
  for(const values of [state,other]){values[3]=1;values[7]=1;values[11]=1;}
  state[23]=1;state[27]=1;state[31]=1;state[13]=1200;
  const sim={HEAPF32:heap,_predict_buffer:()=>0,_predict_restore:()=>{},_predict_step:()=>{},_predict_state:()=>512*4,_predict_other:()=>800*4};
  const predictor=new ClientPrediction(sim),prediction=new Float32Array(199);prediction[17]=2;
  predictor.receive({prediction,tick:100,phase:1,inputTime:1000,inputAcknowledged:true,snapCamera:true,state},0);
  const sample=predictor.update(1000,0,{throttle:0,steer:0,pitch:0,yaw:0,roll:0,jump:0,boost:0,slide:0});
  assert.equal(sample.a.state[1],-10);assert.equal(sample.b.state[1],0);
  assert.ok(Math.abs(sample.a.state[3]-Math.cos(2/120))<1e-6);
  assert.ok(Math.abs(sample.a.state[4]+Math.sin(2/120))<1e-6,'previous rotation uses the world angular velocity axis');
});
