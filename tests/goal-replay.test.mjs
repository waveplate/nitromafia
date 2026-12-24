import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GoalReplay,replayFrameBytes,REPLAY_HZ} from '../src/goal-replay.js';

function snapshot(tick,count=2,playerIndex=0){
  const state=new Float32Array(256);state[40]=34;
  state.set([tick,0,100,1,0,0,0,1,0,0,0,1,100,0,0],20);
  for(let i=0;i<34;i++)state[48+i*6+3]=i%2;
  const cars=Array.from({length:count},(_,i)=>{const car=new Float32Array(24);car[0]=tick+i*1000;car[1]=i;car[3]=car[7]=car[11]=1;car[15]=50+i;car[20]=tick;car[23]=i%2;return car;});
  return {tick,cars,state,playerIndex,remaining:300-tick/120,scores:[0,0],phase:1,arrival:1000,phaseLeft:720};
}

test('five-minute storage math and the rolling buffer stay bounded',()=>{
  assert.equal(replayFrameBytes(2),404);assert.equal(replayFrameBytes(4),596);
  for(const count of [2,4]){
    const replay=new GoalReplay(snapshot(0,count).state);
    for(let tick=0;tick<36000;tick+=2)replay.record(snapshot(tick,count));
    assert.ok(replay.frames.length<=8*REPLAY_HZ+2);
    assert.ok(replay.byteLength<=replayFrameBytes(count)*(8*REPLAY_HZ+2));
  }
});

test('2v2 playback interpolates the actual player, all remote cars and pads without mutation',()=>{
  const replay=new GoalReplay(snapshot(0,4).state);
  for(let tick=0;tick<=720;tick+=4)replay.record(snapshot(tick,4,2));
  replay.onGoal({tick:720,team:0,replayTicks:720,position:[720,0,100]});
  const live={...snapshot(960,4,2),phase:4,phaseLeft:360};
  const view=replay.sample(live,1000),expected=replay.playbackTick;
  assert.ok(Math.abs(view.a.state[0]+(view.b.state[0]-view.a.state[0])*view.alpha-(expected+2000))<.001);
  assert.deepEqual(view.a.others.map(car=>car[1]),[0,1,3]);
  assert.equal(view.a.state[15],52);assert.equal(view.a.state[41],0);assert.equal(view.a.others[0][23],0);assert.equal(view.a.others[1][23],1);
  assert.equal(view.a.state[48+6+3],1);assert.equal(view.a.state[48+3],0);
  assert.equal(live.state[20],960,'playback must not overwrite live snapshots');
  const progress=replay.progress;replay.sample({...live,phaseLeft:400},1000);assert.equal(replay.progress,progress,'jitter cannot rewind playback');
});

test('a goal event before its final datagram captures the goal; a lost datagram has an exact ball endpoint',()=>{
  const replay=new GoalReplay(snapshot(0).state);
  for(let tick=0;tick<=716;tick+=4)replay.record(snapshot(tick));
  replay.onGoal({tick:720,team:1,position:[10,-5400,100],replayTicks:720});
  assert.equal(replay.clip.at(-1)[0],720);assert.deepEqual(Array.from(replay.clip.at(-1).slice(52,55)),[10,-5400,100]);
  const final=snapshot(720);final.phase=2;final.state[20]=123;replay.record(final);final.state[20]=999;
  assert.equal(replay.clip.at(-1)[52],123,'recorded frames own their data');
});

test('skip is local, packet loss is tolerated, and the next kickoff clears playback',()=>{
  const replay=new GoalReplay(snapshot(0).state);
  for(const tick of [0,4,100,400,716])replay.record(snapshot(tick));
  replay.onGoal({tick:720,team:0,position:[0,5400,100],replayTicks:720});
  const live={...snapshot(960),phase:4};assert.ok(replay.sample(live,1000));
  replay.skip();assert.equal(replay.sample(live,1010),null);assert.equal(replay.playing,false);assert.equal(replay.inReplay,true);
  replay.record({...snapshot(1800),phase:0});assert.equal(replay.sample({...live,phase:0},2000),null);
  assert.equal(replay.clip.length,0);assert.equal(replay.inReplay,false);assert.equal(replay.byteLength,0);
  replay.reset();assert.equal(replay.sample(live,1000),null,'no history cannot crash playback');
});
