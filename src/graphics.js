export const GRAPHICS_PRESETS={
  performance:{renderScale:.65,frameLimit:120,antialias:'off',carLighting:'simple',reflections:false,fenceDetail:false,scenery:false,effects:false,menuAnimation:false,grass:false},
  balanced:{renderScale:.85,frameLimit:120,antialias:'fxaa',carLighting:'simple',reflections:false,fenceDetail:true,scenery:true,effects:true,menuAnimation:true,grass:true},
  quality:{renderScale:1,frameLimit:120,antialias:'off',carLighting:'full',reflections:true,fenceDetail:true,scenery:true,effects:true,menuAnimation:true,grass:true},
};
const CONTROLS=[['time-of-day','timeOfDay'],['antialias','antialias'],['render-scale','renderScale'],['frame-limit','frameLimit'],['car-lighting','carLighting'],['reflections','reflections'],['fence-detail','fenceDetail'],['scenery','scenery'],['effects','effects'],['menu-animation','menuAnimation'],['grass','grass']];
export function loadGraphics(){
  let saved={};try{const parsed=JSON.parse(localStorage.getItem('nitromafia-graphics')||'{}');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))saved=parsed;}catch{}
  if(![2,3].includes(saved.defaultsVersion))saved={};
  if(saved.defaultsVersion===2&&saved.preset!=='custom'){saved.renderScale=1;saved.antialias='off';}
  saved.defaultsVersion=3;
  const config={defaultsVersion:3,timeOfDay:'twilight',...(GRAPHICS_PRESETS[saved.preset]||GRAPHICS_PRESETS.quality),preset:'quality',...saved};
  config.renderScale=Math.max(.5,Math.min(1.25,Number(config.renderScale)||1));
  if(![0,30,60,120].includes(Number(config.frameLimit)))config.frameLimit=120;
  config.carLighting=config.carLighting==='simple'?'simple':'full';
  config.antialias=['off','fxaa','msaa4'].includes(config.antialias)?config.antialias:'off';config.timeOfDay=['day','twilight','night'].includes(config.timeOfDay)?config.timeOfDay:'twilight';
  return config;
}
export class GraphicsSettings{
  constructor(onChange){
    const grassRow=document.createElement('label');
    grassRow.className='setting-row';
    grassRow.innerHTML='3D grass<input id="grass" type="checkbox" checked><span class="switch"></span>';
    document.querySelector('#scenery').closest('label').after(grassRow);
    document.querySelector('#time-of-day').add(new Option('Night','night'));
    this.config=loadGraphics();this.onChange=onChange;
    document.querySelector('#graphics-preset').addEventListener('change',event=>{
      const preset=event.target.value;if(!GRAPHICS_PRESETS[preset])return;
      Object.assign(this.config,GRAPHICS_PRESETS[preset],{preset});this.save();this.sync();
    });
    for(const [id,key] of CONTROLS){
      const element=document.querySelector(`#${id}`);element.addEventListener(element.type==='range'?'input':'change',()=>{
        this.config[key]=element.type==='checkbox'?element.checked:['renderScale','frameLimit'].includes(key)?Number(element.value):element.value;
        if(key!=='timeOfDay')this.config.preset='custom';this.save();this.sync();
      });
    }
    this.sync();
  }
  save(){try{localStorage.setItem('nitromafia-graphics',JSON.stringify(this.config));}catch{}this.onChange(this.config);}
  sync(){
    document.querySelector('#graphics-preset').value=this.config.preset;
    document.querySelector('#render-scale-value').value=`${Math.round(this.config.renderScale*100)}%`;
    for(const [id,key] of CONTROLS){
      const element=document.querySelector(`#${id}`);if(element.type==='checkbox')element.checked=!!this.config[key];else element.value=this.config[key];
    }
  }
}
