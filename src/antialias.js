import { HalfFloatType, UnsignedByteType, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

export class Antialias{
  constructor(renderer,scene,camera){this.renderer=renderer;this.scene=scene;this.camera=camera;this.mode='off';this.size=new Vector2();}
  setMode(mode){
    if(mode===this.mode)return;
    this.dispose();this.mode=mode;
    if(mode==='off')return;
    const renderer=this.renderer,samples=mode==='msaa4'?Math.min(4,renderer.capabilities.maxSamples):0;
    const target=new WebGLRenderTarget(1,1,{samples,type:renderer.extensions.has('EXT_color_buffer_float')?HalfFloatType:UnsignedByteType});
    this.composer=new EffectComposer(renderer,target);
    this.renderPass=new RenderPass(this.scene,this.camera);this.composer.addPass(this.renderPass);this.output=new OutputPass();this.composer.addPass(this.output);
    if(mode==='fxaa'||samples<2){this.fxaa=new ShaderPass(FXAAShader);this.composer.addPass(this.fxaa);}
    this.resize();
  }
  resize(){
    if(!this.composer)return;
    this.renderer.getSize(this.size);this.composer.setPixelRatio(this.renderer.getPixelRatio());this.composer.setSize(this.size.x,this.size.y);
    this.renderer.getDrawingBufferSize(this.size);this.fxaa?.uniforms.resolution.value.set(1/this.size.x,1/this.size.y);
  }
  render(camera=this.camera){
    if(!this.composer||this.renderer.getRenderTarget()){this.renderer.render(this.scene,camera);return;}
    this.renderPass.camera=camera;
    // Keep performance counters useful across the scene and fullscreen passes.
    const reset=this.renderer.info.autoReset;this.renderer.info.autoReset=false;this.renderer.info.reset();
    try{this.composer.render(0);}finally{this.renderer.info.autoReset=reset;}
  }
  dispose(){this.composer?.dispose();this.output?.dispose();this.fxaa?.dispose();this.composer=this.output=this.fxaa=null;}
}
