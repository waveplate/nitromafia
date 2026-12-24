import * as T from 'three';

const STEP=1/120,KEYS=['throttle','steer','pitch','yaw','roll','jump','boost','slide'];
const controlsEqual=(a,b)=>KEYS.every(key=>a[key]===b[key]);

export class ClientPrediction{
  constructor(sim){
    this.sim=sim;this.supported=typeof sim._predict_restore==='function';
    this.previous=new Float32Array(256);this.current=new Float32Array(256);this.otherPrevious=new Float32Array(72);this.otherCurrent=new Float32Array(72);
    this.a={state:new Float32Array(256),remote:new Float32Array(72)};this.b={state:new Float32Array(256),remote:new Float32Array(72)};
    for(const frame of [this.a,this.b]){frame.others=Array.from({length:3},(_,i)=>frame.remote.subarray(i*24,(i+1)*24));frame.opponent=frame.others[0];}
    this.poses=[{offset:0,rotation:3,other:false},{offset:20,rotation:23,other:false},...Array.from({length:3},(_,i)=>({offset:i*24,rotation:i*24+3,other:true,remote:i}))].map(pose=>({...pose,error:new T.Vector3(),turn:new T.Quaternion()}));
    this.matrix=new T.Matrix4();this.x=new T.Vector3();this.y=new T.Vector3();this.z=new T.Vector3();this.q=new T.Quaternion();this.r=new T.Quaternion();this.identity=new T.Quaternion();this.reset();
  }
  reset(){this.initialized=false;this.pending=null;this.history=[];this.accumulator=0;this.headTime=0;this.phase=0;this.timeOffset=null;for(const pose of this.activePoses||this.poses){pose.error.set(0,0,0);pose.turn.identity();}this.stats={corrections:0,maxCorrection:0,replayedTicks:0,simulationMs:0};}
  receive(snapshot,team){if(this.supported&&snapshot.prediction){this.pending=snapshot;this.team=team;this.count=snapshot.cars?.length||2;this.remoteSlots=Array.from({length:this.count},(_,i)=>i).filter(i=>i!==team);this.activePoses=this.poses.slice(0,this.count+1);}}
  read(){
    const sim=this.sim;let pointer=sim._predict_state();this.current.set(sim.HEAPF32.subarray(pointer/4,pointer/4+256));
    pointer=sim._predict_others?sim._predict_others():sim._predict_other();this.otherCurrent.set(sim.HEAPF32.subarray(pointer/4,pointer/4+(sim._predict_others?72:24)));
  }
  step(controls,ticks=1){const c=controls;this.sim._predict_step(c.throttle,c.steer,c.pitch,c.yaw,c.roll,+!!c.jump,+!!c.boost,+!!c.slide,ticks);}
  rotation(state,offset,result){this.x.fromArray(state,offset);this.y.fromArray(state,offset+3);this.z.fromArray(state,offset+6);this.matrix.makeBasis(this.x,this.y,this.z);return result.setFromRotationMatrix(this.matrix).normalize();}
  update(now,dt,controls){
    if(!this.initialized&&!this.pending)return null;
    const started=performance.now(),incoming=this.pending;this.pending=null;
    if(!this.initialized||now-this.headTime>250){this.headTime=now;this.accumulator=0;this.history=[];}
    const running=this.initialized&&(this.phase===1||this.phase===2);
    if(running){
      this.accumulator+=dt;
      while(this.accumulator>=STEP){
        this.previous.set(this.current);this.otherPrevious.set(this.otherCurrent);this.step(controls);this.read();
        this.accumulator-=STEP;this.headTime+=STEP*1000;this.history.push({time:this.headTime,controls:{...controls}});
      }
    }else{this.headTime=now;this.accumulator=0;this.history=[];}
    if(incoming){
      const hard=!this.initialized||incoming.snapCamera||incoming.phase===0||this.current[41]!==incoming.state[41];
      const oldState=new Float32Array(this.current),oldOther=new Float32Array(this.otherCurrent);
      const pointer=this.sim._predict_buffer();this.sim.HEAPF32.set(incoming.prediction,pointer/4);if(this.sim._predict_restore_v2)this.sim._predict_restore_v2(this.team,this.count,incoming.tick);else this.sim._predict_restore(this.team,incoming.tick);
      // Calibrate the input/server time relationship during kickoff. Keep it
      // steady during play: individual ACK delays must not add/remove replay
      // ticks on every packet, which would recreate network jitter locally.
      const observedOffset=incoming.inputTime-incoming.tick*STEP*1000;
      if(this.timeOffset===null)this.timeOffset=observedOffset;
      if(incoming.inputAcknowledged){
        if(incoming.phase===0)this.timeOffset+=(observedOffset-this.timeOffset)*.1;
        else this.timeOffset+=T.MathUtils.clamp((observedOffset-this.timeOffset)*.005,-.015,.015);
      }
      const replayAfter=incoming.tick*STEP*1000+this.timeOffset;
      const pending=incoming.phase===1||incoming.phase===2?this.history.filter(frame=>frame.time>replayAfter).slice(-32):[];
      for(let i=0;i<pending.length-1;){let end=i+1;while(end<pending.length-1&&controlsEqual(pending[i].controls,pending[end].controls))end++;this.step(pending[i].controls,end-i);i=end;}
      this.read();this.previous.set(this.current);this.otherPrevious.set(this.otherCurrent);
      if(pending.length){this.step(pending.at(-1).controls);this.read();}
      else if(incoming.phase===1||incoming.phase===2){
        // Even a zero-replay snapshot needs a previous pose. Duplicating its
        // endpoint would drop interpolation whenever a very fresh packet lands.
        for(const pose of this.activePoses||this.poses){
          const state=pose.other?this.otherCurrent:this.current,previous=pose.other?this.otherPrevious:this.previous,velocity=pose.other?pose.offset+12:pose.offset===20?32:12;
          for(let i=0;i<3;i++)previous[pose.offset+i]-=state[velocity+i]*STEP;
          const angular=!pose.other&&pose.offset===20?this.count*73+15:(pose.other?this.remoteSlots[pose.remote]:this.team)*73+15;
          this.rotation(state,pose.rotation,this.q);this.x.fromArray(incoming.prediction,angular);const speed=this.x.length();
          if(speed>1e-6){this.x.multiplyScalar(1/speed);this.r.setFromAxisAngle(this.x,-speed*STEP);this.q.premultiply(this.r);}
          this.matrix.makeRotationFromQuaternion(this.q);const e=this.matrix.elements;previous.set([e[0],e[1],e[2],e[4],e[5],e[6],e[8],e[9],e[10]],pose.rotation);
        }
      }
      this.stats.replayedTicks+=pending.length;
      for(const pose of this.activePoses||this.poses){
        const before=pose.other?oldOther:oldState,after=pose.other?this.otherCurrent:this.current,o=pose.offset;
        this.x.set(before[o]-after[o],before[o+1]-after[o+1],before[o+2]-after[o+2]);
        const distance=this.x.length();this.stats.maxCorrection=Math.max(this.stats.maxCorrection,distance);
        if(hard||distance>500){pose.error.set(0,0,0);pose.turn.identity();}
        else{
          pose.error.add(this.x);
          this.rotation(before,pose.rotation,this.q);this.q.premultiply(pose.turn);
          this.rotation(after,pose.rotation,this.r).invert();pose.turn.copy(this.q).multiply(this.r).normalize();
        }
      }
      this.phase=incoming.phase;this.initialized=true;this.stats.corrections++;
      this.history=this.history.filter(frame=>now-frame.time<1500);
    }
    const decay=Math.exp(-dt*22);
    this.a.state.set(this.previous);this.b.state.set(this.current);this.a.remote.set(this.otherPrevious);this.b.remote.set(this.otherCurrent);
    for(const pose of this.activePoses||this.poses){
      pose.error.multiplyScalar(decay);pose.turn.slerp(this.identity,1-decay);
      for(const frame of [this.a,this.b]){
        const state=pose.other?frame.remote:frame.state,o=pose.offset;
        state[o]+=pose.error.x;state[o+1]+=pose.error.y;state[o+2]+=pose.error.z;
        this.rotation(state,pose.rotation,this.q).premultiply(pose.turn);this.matrix.makeRotationFromQuaternion(this.q);const e=this.matrix.elements;
        state.set([e[0],e[1],e[2],e[4],e[5],e[6],e[8],e[9],e[10]],pose.rotation);
      }
    }
    this.stats.simulationMs=performance.now()-started;
    return {a:this.a,b:this.b,alpha:this.accumulator/STEP};
  }
}
