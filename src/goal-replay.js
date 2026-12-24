export const REPLAY_HZ=30,REPLAY_SECONDS=6,HISTORY_SECONDS=8;
// Tick, clock, scores; 24 floats/car, 15 for the ball, 34 pad flags. No prediction state.
export const replayFrameBytes=count=>(4+count*24+15+34)*4;

export class GoalReplay{
  constructor(template){this.template=new Float32Array(template);this.reset();}
  reset(){this.frames=[];this.clip=[];this.goal=null;this.inReplay=false;this.playing=false;this.skipped=false;this.progress=0;this.playbackTick=0;this.lastPhase=null;this.views=null;}
  record(snapshot){
    if(snapshot.phase===0){if(this.lastPhase!==0)this.reset();this.lastPhase=0;return;}
    this.lastPhase=snapshot.phase;
    if(![1,2].includes(snapshot.phase)||this.goal&&snapshot.tick>this.goal.tick+2)return;
    const last=this.frames.at(-1),final=this.goal&&snapshot.tick>=this.goal.tick;
    if(last&&snapshot.tick-last[0]<120/REPLAY_HZ&&!final)return;
    if(last&&snapshot.tick<=last[0])return;
    const count=snapshot.cars.length,frame=new Float32Array(replayFrameBytes(count)/4);
    frame.set([snapshot.tick,snapshot.remaining,...snapshot.scores]);let offset=4;
    for(const car of snapshot.cars){frame.set(car,offset);offset+=24;}
    frame.set(snapshot.state.subarray(20,35),offset);offset+=15;
    for(let i=0;i<34;i++)frame[offset+i]=snapshot.state[48+i*6+3];
    this.frames.push(frame);
    while(this.frames.length>HISTORY_SECONDS*REPLAY_HZ+2||snapshot.tick-this.frames[0][0]>HISTORY_SECONDS*120)this.frames.shift();
    if(this.goal)this.capture();
  }
  onGoal(event,latest){
    this.goal={tick:event.tick??latest?.tick??0,team:event.team,ticks:event.replayTicks||REPLAY_SECONDS*120,position:event.position};
    this.capture();
  }
  capture(){
    if(!this.goal)return;
    const end=this.goal.tick+2,start=this.goal.tick-REPLAY_SECONDS*120;
    this.clip=this.frames.filter(frame=>frame[0]>=start&&frame[0]<=end);
    // The reliable goal event still supplies the final ball position if its datagram was lost.
    const last=this.clip.at(-1);
    if(last&&last[0]<this.goal.tick&&this.goal.position){const final=last.slice(),count=(last.length-53)/24;final[0]=this.goal.tick;final.set(this.goal.position,4+count*24);this.clip.push(final);}
  }
  skip(){this.skipped=true;this.playing=false;}
  unpack(frame,count,playerIndex,out){
    const state=out.state;state.set(this.template);const offset=4+playerIndex*24,car=frame.subarray(offset,offset+24);
    state.set(car.subarray(0,20));state[36]=frame[0];state[37]=car[20];state[38]=car[21];state[39]=car[22];state[41]=car[23];
    state.set(frame.subarray(4+count*24,4+count*24+15),20);
    for(let i=0;i<34;i++){state[48+i*6+3]=frame[4+count*24+15+i];state[48+i*6+5]=0;}
    let remote=0;for(let i=0;i<count;i++)if(i!==playerIndex){out.others[remote++].set(frame.subarray(4+i*24,4+(i+1)*24));}
    out.opponent=out.others[0];
  }
  sample(latest,now){
    if(latest?.phase!==4){this.inReplay=false;this.playing=false;return null;}
    if(!this.inReplay){this.inReplay=true;this.skipped=false;this.progress=0;}
    this.playing=!this.skipped&&this.clip.length>=2;
    if(!this.playing)return null;
    const count=latest.cars.length,playerIndex=latest.playerIndex;
    if(!this.views||this.views[0].others.length!==count-1)this.views=Array.from({length:2},()=>({state:new Float32Array(256),others:Array.from({length:count-1},()=>new Float32Array(24))}));
    const duration=this.goal.ticks,elapsed=duration-latest.phaseLeft+Math.max(0,now-latest.arrival)*.12;
    this.progress=Math.max(this.progress,Math.min(1,Math.max(0,elapsed/duration)));
    this.playbackTick=this.clip[0][0]+this.progress*(this.clip.at(-1)[0]-this.clip[0][0]);
    let index=0;while(index<this.clip.length-2&&this.clip[index+1][0]<this.playbackTick)index++;
    const a=this.clip[index],b=this.clip[index+1];
    this.unpack(a,count,playerIndex,this.views[0]);this.unpack(b,count,playerIndex,this.views[1]);
    return {a:this.views[0],b:this.views[1],alpha:Math.max(0,Math.min(1,(this.playbackTick-a[0])/(b[0]-a[0]||1)))};
  }
  get byteLength(){return new Set([...this.frames,...this.clip]).size*(this.frames[0]?.byteLength||this.clip[0]?.byteLength||0);}
}
