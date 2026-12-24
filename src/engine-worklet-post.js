/* Antonio-R1 engine-sound-generator (MIT); Nitromafia worklet bridge. */
class NitromafiaEngineProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [
    {name:'rpm',defaultValue:850,minValue:0,maxValue:10000,automationRate:'a-rate'},
    {name:'throttle',defaultValue:0,minValue:0,maxValue:1,automationRate:'a-rate'},
    {name:'enabled',defaultValue:0,minValue:0,maxValue:1,automationRate:'k-rate'},
  ];}
  constructor(options){
    super();const p=options.processorOptions,length=value=>Math.max(1,Math.round(value));
    this.maximum=2048;this.buffers=Array.from({length:5},()=>Module._malloc(this.maximum*4));
    const muffler=p.mufflerElementsLength.map(length),mufflerPointer=Module._malloc(muffler.length*4);Module.HEAPU32.set(muffler,mufflerPointer/4);
    this.generator=new Module.EngineSoundGenerator(sampleRate,p.cylinders,length(p.intakeWaveguideLength),length(p.exhaustWaveguideLength),length(p.extractorWaveguideLength),p.intakeOpenReflectionFactor,p.intakeClosedReflectionFactor,p.exhaustOpenReflectionFactor,p.exhaustClosedReflectionFactor,p.ignitionTime,length(p.straightPipeWaveguideLength),p.straightPipeReflectionFactor,mufflerPointer,muffler.length,p.action,length(p.outletWaveguideLength),p.outletReflectionFactor);
    Module._free(mufflerPointer);this.blockSize=0;
    this.port.onmessage=event=>{
      const p=event.data.parameters;if(!p)return;
      const muffler=p.mufflerElementsLength.map(length),pointer=Module._malloc(muffler.length*4);Module.HEAPU32.set(muffler,pointer/4);
      this.generator.updateParameters(p.cylinders,length(p.intakeWaveguideLength),length(p.exhaustWaveguideLength),length(p.extractorWaveguideLength),p.intakeOpenReflectionFactor,p.intakeClosedReflectionFactor,p.exhaustOpenReflectionFactor,p.exhaustClosedReflectionFactor,p.ignitionTime,length(p.straightPipeWaveguideLength),p.straightPipeReflectionFactor,pointer,muffler.length,p.action,length(p.outletWaveguideLength),p.outletReflectionFactor);
      Module._free(pointer);this.blockSize=0;
    };
  }
  process(inputs,outputs,parameters){
    const size=outputs[0][0].length;if(!parameters.enabled[0])return true;
    if(size>this.maximum)return true;
    if(size!==this.blockSize){this.blockSize=size;this.channels=this.buffers.slice(2).map(pointer=>new Float32Array(Module.HEAPF32.buffer,pointer,size));}
    Module.HEAPF32.set(parameters.rpm,this.buffers[0]/4);Module.HEAPF32.set(parameters.throttle,this.buffers[1]/4);
    this.generator.generateSound(currentFrame,sampleRate,this.buffers[0],parameters.rpm.length,this.buffers[1],parameters.throttle.length,this.buffers[2],size,this.buffers[3],size,this.buffers[4],size);
    for(let i=0;i<3;i++)outputs[i][0].set(this.channels[i]);return true;
  }
}
registerProcessor('nitromafia-engine',NitromafiaEngineProcessor);
