// Antonio-R1's engine-sound-generator, compiled to a self-contained AudioWorklet.
import {ENGINE_PARAMETERS,loadEngineConfig,sanitizeEngineConfig,engineParameters} from './engine-config.js';
export {ENGINE_PARAMETERS};
const modules=new WeakMap();

export class EngineDynamics{
  constructor(){this.gear=0;}
  sample(state,controls,active){
    const speed=Math.hypot(state[12],state[13],state[14]),boost=!!state[19],throttle=Math.abs(controls.throttle);
    const boostingWithoutThrottle=boost&&throttle<0.05;
    const load=throttle;
    const up=[500,900,1350,1850],down=[0,350,750,1150,1650];
    while(this.gear<4&&speed>up[this.gear])this.gear++;
    while(this.gear>0&&speed<down[this.gear])this.gear--;
    const forward=state[12]*state[3]+state[13]*state[4]+state[14]*state[5],ratio=forward< -30?4:[11.5,6.7,4.7,3.4,2.65][this.gear];
    let rpm=850+speed*ratio+load*300;
    if(!state[16])rpm=Math.max(rpm,1100+load*4800+speed*.35);
    const engineActive=active&&!state[41]&&!boostingWithoutThrottle;
    return {rpm:Math.max(850,Math.min(7800,rpm)),load,active:engineActive,speed};
  }
}

export class GeneratedEngine{
  constructor(context,output){this.context=context;this.output=output;this.config=loadEngineConfig();this.dynamics=new EngineDynamics();this.ready=false;this.wasActive=false;this.loaded=this.load().catch(error=>{this.error=error.message;return false;});}
  async load(){
    const context=this.context;if(!context.audioWorklet||typeof AudioWorkletNode==='undefined')return false;
    if(!modules.has(context))modules.set(context,context.audioWorklet.addModule('/audio/engine-generator/engine-worklet.js?v=settings-3'));
    await modules.get(context);
    this.node=new AudioWorkletNode(context,'nitromafia-engine',{numberOfInputs:0,numberOfOutputs:3,outputChannelCount:[1,1,1],processorOptions:engineParameters(this.config),parameterData:{rpm:850,throttle:0,enabled:0}});
    this.mix=context.createGain();this.mix.gain.value=0;
    this.clamp=context.createWaveShaper();this.clamp.curve=new Float32Array([-1,0,1]);
    this.channels=[this.config.intakeVolume,this.config.blockVolume,this.config.outletVolume].map((level,index)=>{const gain=context.createGain();gain.gain.value=level;this.node.connect(gain,index);gain.connect(this.clamp);return gain;});
    this.clamp.connect(this.mix).connect(this.output);
    this.node.onprocessorerror=()=>{this.ready=false;this.error='Engine AudioWorklet stopped';this.mix.gain.value=0;};
    this.parameterKey=JSON.stringify(engineParameters(this.config));this.ready=true;return true;
  }
  configure(config){
    this.config=sanitizeEngineConfig(config);if(!this.ready)return;
    const now=this.context.currentTime;
    [this.config.intakeVolume,this.config.blockVolume,this.config.outletVolume].forEach((level,index)=>this.channels[index].gain.setTargetAtTime(level,now,.04));
    const parameters=engineParameters(this.config),key=JSON.stringify(parameters);
    if(key!==this.parameterKey){this.node.port.postMessage({parameters});this.parameterKey=key;}
  }
  setPreview(enabled){
    enabled=!!enabled;if(enabled===!!this.preview)return;this.preview=enabled;this.previewStarted=this.context.currentTime;
    if(!enabled&&this.ready){const now=this.context.currentTime;this.mix.gain.setTargetAtTime(0,now,.05);const running=this.node.parameters.get('enabled');running.cancelScheduledValues(now);running.setValueAtTime(0,now+.18);this.wasActive=false;}
  }
  update(state,controls,active){
    if(!this.ready)return;const now=this.context.currentTime;
    const phase=((now-(this.previewStarted||0))%2.8)/2.8,rev=(1-Math.cos(phase*Math.PI*2))*.5;
    const engine=this.preview?{rpm:850+rev*6650,load:phase<.5?.3+rev*.7:.07,active:true}:this.dynamics.sample(state,controls,active);this.rpm=engine.rpm;this.loadValue=engine.load;
    // Revs follow wheel speed while coasting; releasing throttle never mutes combustion.
    this.node.parameters.get('rpm').setTargetAtTime(engine.rpm,now,this.preview?.055:engine.rpm<(this.previousRpm||engine.rpm)?.25:.07);this.previousRpm=engine.rpm;
    this.node.parameters.get('throttle').setTargetAtTime(engine.load,now,.08);
    this.mix.gain.setTargetAtTime(engine.active?this.config.volume:0,now,.06);
    if(engine.active!==this.wasActive){
      const enabled=this.node.parameters.get('enabled');enabled.cancelScheduledValues(now);enabled.setValueAtTime(engine.active?1:0,engine.active?now:now+.18);this.wasActive=engine.active;
    }
  }
}
