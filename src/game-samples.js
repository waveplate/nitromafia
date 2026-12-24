import { localAssets } from './local-assets.js';
const FILES=['engine-idle','engine-drive','engine-intake','engine-coast','boost-start','boost-loop','boost-end','ball-hit-1','goal','ui-move','ui-confirm'];

export function engineActivity(state,controls,active){
  if(!active)return 0;
  const speed=Math.hypot(state[12],state[13],state[14]);
  // Ignore suspension jitter at rest, then bring coasting audio in gradually.
  return Math.min(1,Math.max(Math.abs(controls.throttle),Math.max(0,speed-20)/100));
}

function seamlessLoop(context,buffer){
  const overlap=Math.min(Math.round(buffer.sampleRate*.025),Math.floor(buffer.length/4));
  if(overlap<2)return buffer;
  const length=buffer.length-overlap,result=context.createBuffer(buffer.numberOfChannels,length,buffer.sampleRate);
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
    const input=buffer.getChannelData(channel),output=result.getChannelData(channel);output.set(input.subarray(0,length));
    for(let i=0;i<overlap;i++){
      const blend=(1-Math.cos(Math.PI*i/(overlap-1)))/2;
      output[i]=input[length+i]*(1-blend)+input[i]*blend;
    }
  }
  return result;
}

export class RecordedSFX{
  constructor(context,output){this.context=context;this.output=output;this.buffers=new Map();this.loops={};this.ready=false;this.wasBoosting=false;this.loaded=this.load();}
  async load(){
    if(!localAssets.recordedAudio)return;
    await Promise.allSettled(FILES.map(async name=>{
      const response=await fetch(`/audio/rocket-league/${name}.ogg`);if(!response.ok)throw new Error(name);
      this.buffers.set(name,await this.context.decodeAudioData(await response.arrayBuffer()));
    }));
    for(const name of ['engine-idle','engine-drive','engine-intake','engine-coast','boost-loop']){
      const buffer=this.buffers.get(name);if(!buffer)continue;
      const source=this.context.createBufferSource(),gain=this.context.createGain();source.buffer=seamlessLoop(this.context,buffer);source.loop=true;gain.gain.value=0;
      source.connect(gain);
      let filter;
      if(name.startsWith('engine-')){filter=this.context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=name==='engine-idle'?900:6500;filter.Q.value=.55;gain.connect(filter).connect(this.output);}
      else gain.connect(this.output);
      source.start();this.loops[name]={source,gain,filter};
    }
    this.ready=!!this.loops['engine-idle']&&!!this.loops['engine-drive'];
  }
  play(name,gain=.4,rate=1,limit=Infinity){
    const buffer=this.buffers.get(name);if(!buffer)return false;
    const source=this.context.createBufferSource(),envelope=this.context.createGain(),now=this.context.currentTime,seconds=Math.min(buffer.duration/rate,limit);
    source.buffer=buffer;source.playbackRate.value=rate;source.connect(envelope).connect(this.output);
    envelope.gain.setValueAtTime(gain,now);envelope.gain.setValueAtTime(gain,now+Math.max(0,seconds-.05));envelope.gain.linearRampToValueAtTime(0,now+seconds);
    source.start(now,0,Math.min(buffer.duration,seconds*rate));source.onended=()=>{source.disconnect();envelope.disconnect();};return true;
  }
  impact(strength=1){return this.play('ball-hit-1',.20+Math.min(1,Math.max(0,strength))*.28,1,.5);}
  update(state,controls,active,engine=true){
    const throttle=Math.abs(controls.throttle),boosting=active&&!!state[19];
    const boostingWithoutThrottle=boosting&&throttle<0.05;
    const engineActive=active&&engine&&!boostingWithoutThrottle;
    const now=this.context.currentTime,speed=Math.min(1,Math.hypot(state[12],state[13],state[14])/2300),activity=engineActivity(state,controls,engineActive);
    if(boosting&&!this.wasBoosting)this.play('boost-start',.28);
    if(active&&!boosting&&this.wasBoosting)this.play('boost-end',.18);
    this.wasBoosting=boosting;
    const rpm=1100+speed*4200+throttle*1600;
    for(const [name,level,rate] of [
      ['engine-idle',engineActive?.045*(1-activity)+.055*activity*(1-speed):0,.85+speed*.6],
      ['engine-drive',engineActive?activity*(throttle*.14+speed*.035):0,rpm/4300],
      ['engine-intake',engineActive?activity*(.07+throttle*.20):0,rpm/3900],
      ['engine-coast',engineActive?activity*(1-throttle)*(.12+speed*.08):0,rpm/4400],
      ['boost-loop',boosting?.27:0,1],
    ]){
      const loop=this.loops[name];if(!loop)continue;
      loop.gain.gain.setTargetAtTime(level,now,.055);loop.source.playbackRate.setTargetAtTime(rate,now,.09);
    }
  }
}
