const RATE=.12;
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));

// Packet arrival is a clock observation, never the start of a new render frame.
export class SnapshotClock{
  constructor(){this.reset();}
  reset(){this.offsets=[];this.tick=null;this.renderTick=null;this.lastNow=null;this.lastSample=null;this.lastPacket=null;this.jitter=0;this.delay=60;}
  observe(snapshot){
    const {tick,arrival}=snapshot;
    if(this.lastPacket){
      const variation=Math.abs(arrival-this.lastPacket.arrival-(tick-this.lastPacket.tick)/RATE);
      this.jitter+=(variation-this.jitter)/16;
    }
    this.lastPacket={tick,arrival};this.offsets.push({time:arrival,offset:arrival-tick/RATE});
    this.offsets=this.offsets.filter(value=>arrival-value.time<3000).slice(-180);
    if(this.tick===null){this.tick=tick;this.lastNow=arrival;}
  }
  sample(now,latestTick){
    if(this.tick===null)return null;
    const elapsed=now-this.lastNow,dt=clamp(elapsed,0,250);this.lastNow=now;
    const offset=Math.min(...this.offsets.map(value=>value.offset)),ideal=(now-offset)*RATE;
    if(elapsed>500){this.tick=Math.max(this.tick,ideal);this.renderTick=Math.max(this.renderTick??-Infinity,this.tick-this.delay*RATE);}
    this.tick+=dt*RATE*clamp(1+(ideal-this.tick)*.015,.95,1.05);
    const desiredDelay=clamp(55+this.jitter*3,55,140);this.delay+=(desiredDelay-this.delay)*(1-Math.exp(-dt/600));
    const desired=this.tick-this.delay*RATE;
    if(this.renderTick===null)this.renderTick=desired;
    else this.renderTick+=dt*RATE*clamp(1+(desired-this.renderTick)*.04,.9,1.1);
    // Brief losses can coast forward; a long outage cannot send cars off the map.
    this.renderTick=Math.min(this.renderTick,latestTick+12);
    return this.renderTick;
  }
}
