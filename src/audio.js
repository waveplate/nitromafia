import { RecordedSFX, engineActivity } from './game-samples.js';
import { GeneratedEngine } from './generated-engine.js';

export class GameAudio {
  constructor(context=null){this.enabled=true;if(context)this.setup(context);}
  setup(context){
    this.context=context;this.master=context.createGain();this.master.gain.value=this.enabled?.7:0;
    this.limiter=context.createDynamicsCompressor();this.limiter.threshold.value=-8;this.limiter.knee.value=5;this.limiter.ratio.value=8;this.limiter.attack.value=.002;this.limiter.release.value=.18;
    this.master.connect(this.limiter).connect(context.destination);
    this.gain=context.createGain();this.gain.gain.value=0;this.gain.connect(this.master);
    this.engine=context.createOscillator();this.engine.type='sawtooth';
    const filter=context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=260;
    this.engine.connect(filter).connect(this.gain);this.engine.start();
    // Short, decorrelated stereo impulse: a stadium-like tail without audio downloads.
    this.impulse=context.createBuffer(2,Math.floor(context.sampleRate*1.25),context.sampleRate);
    let seed=713;
    for(let channel=0;channel<2;channel++){
      const samples=this.impulse.getChannelData(channel);let low=0;
      for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;low=low*.55+((seed/4294967296)*2-1)*.45;samples[i]=low*Math.pow(1-i/samples.length,2.5);}
    }
    this.impactNoise=context.createBuffer(2,Math.floor(context.sampleRate*.6),context.sampleRate);
    for(let channel=0;channel<2;channel++){
      const samples=this.impactNoise.getChannelData(channel);
      for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;samples[i]=seed/2147483648-1;}
    }
    if(typeof context.startRendering!=='function'){this.samples=new RecordedSFX(context,this.master);this.generatedEngine=new GeneratedEngine(context,this.master);this.ready=Promise.all([this.samples.loaded,this.generatedEngine.loaded]);}
  }
  setEnabled(value){this.enabled=!!value;if(this.context)this.master.gain.setTargetAtTime((this.enabled||this.enginePreview)?.7:0,this.context.currentTime,.025);}
  previewEngine(enabled){this.enginePreview=!!enabled;if(enabled)this.start();this.generatedEngine?.setPreview(enabled);this.setEnabled(this.enabled);}
  start(){
    if(!this.context){
      const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;
      this.setup(new AudioContext());
    }
    if(this.context.state==='suspended')this.context.resume().catch(()=>{});
  }
  update(state,controls,active){
    if(!this.context)return;const t=this.context.currentTime;
    if(active&&state[37]>(this.lastHit||0))this.tone(160,.12,Math.min(1,Math.hypot(state[12]-state[32],state[13]-state[33],state[14]-state[34])/2200));this.lastHit=state[37];
    this.generatedEngine?.update(state,controls,active&&this.enabled);
    this.samples?.update(state,controls,active&&this.enabled,!this.generatedEngine?.ready);
    const throttle=Math.abs(controls.throttle),boosting=active&&!!state[19];
    const boostingWithoutThrottle=boosting&&throttle<0.05;
    const synthetic=active&&this.enabled&&!this.generatedEngine?.ready&&!this.samples?.ready&&!boostingWithoutThrottle;
    const activity=synthetic?engineActivity(state,controls,synthetic):0;
    this.gain.gain.setTargetAtTime(activity*(.012+throttle*.014),t,.08);
    this.engine.frequency.setTargetAtTime(30+Math.hypot(state[12],state[13],state[14])*.055,t,.1);
  }
  tone(frequency=160,duration=.12,strength=1){
    if(!this.context||!this.enabled)return;if(this.samples?.impact(strength))return;
    const t=this.context.currentTime,o=this.context.createOscillator(),g=this.context.createGain();o.type='sine';o.frequency.setValueAtTime(frequency,t);o.frequency.exponentialRampToValueAtTime(frequency*.45,t+duration);g.gain.setValueAtTime(.08,t);g.gain.exponentialRampToValueAtTime(.001,t+duration);o.connect(g).connect(this.master);o.start(t);o.stop(t+duration);
  }
  ui(kind='move'){if(!this.enabled||!this.context)return;this.samples?.play(kind==='confirm'?'ui-confirm':'ui-move',kind==='confirm'?.28:.22);}
  practicePickups(state, active) {
    const count = state[40];
    const first = !this.padCooldowns || this.padCooldowns.length !== count;
    if (first) this.padCooldowns = new Float32Array(count);
    let small = false, big = false;
    for (let index = 0; index < count; index++) {
      const offset = 48 + index * 6;
      const cooldown = state[offset + 5];
      if (!first && !state[offset + 3] && cooldown > this.padCooldowns[index] + 0.1) {
        if (state[offset + 4]) big = true;
        else small = true;
      }
      this.padCooldowns[index] = cooldown;
    }
    if (active && (small || big)) this.boostPickup(big);
  }
  boostPickup(big = false) {
    if (!this.context || !this.enabled) return;
    const context = this.context, now = context.currentTime;
    const notes = big ? [880, 1320, 1760] : [1320, 1980];
    for (const [index, frequency] of notes.entries()) {
      const start = now + index * 0.025;
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency * 0.8, start);
      oscillator.frequency.exponentialRampToValueAtTime(frequency, start + 0.035);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(big ? 0.12 : 0.09, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, start + (big ? 0.26 : 0.15));
      oscillator.connect(gain).connect(this.master);
      oscillator.start(start);
      oscillator.stop(start + 0.3);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    }
  }
  demolition(distance = 0) {
    if (!this.context || !this.enabled) return;
    const context = this.context, now = context.currentTime;
    const attenuation = 1 / (1 + (distance / 1200) ** 2);
    if (attenuation < 0.025) return;
    const bass = context.createOscillator(), bassGain = context.createGain();
    bass.frequency.setValueAtTime(145, now);
    bass.frequency.exponentialRampToValueAtTime(38, now + 0.4);
    bassGain.gain.setValueAtTime(0.001, now);
    bassGain.gain.exponentialRampToValueAtTime(0.7 * attenuation, now + 0.005);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    bass.connect(bassGain).connect(this.master);
    bass.start(now);bass.stop(now + 0.7);
    bass.onended = () => { bass.disconnect(); bassGain.disconnect(); };
    const noise = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    noise.buffer = this.impactNoise;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(5500, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.5);
    gain.gain.setValueAtTime(0.8 * attenuation, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    noise.connect(filter).connect(gain).connect(this.master);
    noise.start(now);
    noise.onended = () => { noise.disconnect(); filter.disconnect(); gain.disconnect(); };
  }
  goal(ownGoal=false){
    if(!this.context||!this.enabled)return;if(this.samples?.play('goal',ownGoal?.65:.85))return;
    const context=this.context,t=context.currentTime,bus=context.createGain();bus.gain.value=ownGoal?.78:1;bus.connect(this.master);
    const reverb=context.createConvolver(),wet=context.createGain();reverb.buffer=this.impulse;wet.gain.value=.28;bus.connect(reverb).connect(wet).connect(this.master);
    // Low-end punch, with a fast downward sweep rather than a high notification beep.
    const bass=context.createOscillator(),bassGain=context.createGain();bass.type='sine';
    bass.frequency.setValueAtTime(155,t);bass.frequency.exponentialRampToValueAtTime(49,t+.19);bass.frequency.exponentialRampToValueAtTime(39,t+.7);
    bassGain.gain.setValueAtTime(0,t);bassGain.gain.linearRampToValueAtTime(.9,t+.007);bassGain.gain.exponentialRampToValueAtTime(.42,t+.11);bassGain.gain.exponentialRampToValueAtTime(.001,t+.85);
    bass.connect(bassGain).connect(bus);bass.start(t);bass.stop(t+.9);
    // Broadband attack gives the impact weight on small speakers, too.
    const noise=context.createBufferSource(),body=context.createBiquadFilter(),rumble=context.createBiquadFilter(),noiseGain=context.createGain();
    noise.buffer=this.impactNoise;body.type='lowpass';body.frequency.setValueAtTime(2800,t);body.frequency.exponentialRampToValueAtTime(350,t+.38);rumble.type='highpass';rumble.frequency.value=85;
    noiseGain.gain.setValueAtTime(0,t);noiseGain.gain.linearRampToValueAtTime(.75,t+.003);noiseGain.gain.exponentialRampToValueAtTime(.18,t+.065);noiseGain.gain.exponentialRampToValueAtTime(.001,t+.5);
    noise.connect(body).connect(rumble).connect(noiseGain).connect(bus);noise.start(t);noise.stop(t+.6);
    // A short, low brass fifth opens above the impact and decays into the stereo tail.
    const hornFilter=context.createBiquadFilter(),hornGain=context.createGain();hornFilter.type='lowpass';hornFilter.Q.value=.6;hornFilter.frequency.setValueAtTime(650,t);hornFilter.frequency.linearRampToValueAtTime(1700,t+.08);hornFilter.frequency.exponentialRampToValueAtTime(600,t+.7);
    hornGain.gain.setValueAtTime(0,t);hornGain.gain.linearRampToValueAtTime(ownGoal?.045:.075,t+.035);hornGain.gain.setValueAtTime(ownGoal?.04:.065,t+.3);hornGain.gain.exponentialRampToValueAtTime(.001,t+.95);hornFilter.connect(hornGain).connect(bus);
    for(const [i,frequency] of [130.81,196,261.62].entries()){
      const horn=context.createOscillator();horn.type=i===2?'triangle':'sawtooth';horn.detune.value=i===0?-5:i===1?5:0;
      horn.frequency.setValueAtTime(frequency*.975,t);horn.frequency.exponentialRampToValueAtTime(frequency,t+.04);horn.connect(hornFilter);horn.start(t+.015);horn.stop(t+1);
    }
    // Release the temporary graph after its reverb has finished.
    if(typeof context.startRendering!=='function')setTimeout(()=>{bus.disconnect();reverb.disconnect();wet.disconnect();},2600);
  }
}
