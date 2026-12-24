import * as T from 'three';
import { getGamepad, buttonDown, DirectionRepeat } from './gamepad.js';
import { MenuCellwall } from './menu-cellwall.js';

const descriptions={play:'One car. One ball. Free practice.',match:'1v1, 2v2, and rooms. Just wait or practise.',controls:'Keyboard, mouse pilot, or controller.',settings:'Graphics, camera, sound, and practice options.'};

function makeOrb(){
  const group=new T.Group();
  const textureCanvas=document.createElement('canvas');textureCanvas.width=128;textureCanvas.height=128;
  const context=textureCanvas.getContext('2d'),glow=context.createRadialGradient(64,64,4,64,64,64);
  glow.addColorStop(0,'#55c8ff70');glow.addColorStop(.4,'#269aff30');glow.addColorStop(1,'#0088ff00');context.fillStyle=glow;context.fillRect(0,0,128,128);
  const halo=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(textureCanvas),transparent:true,blending:T.AdditiveBlending,depthWrite:false}));halo.scale.set(12,12,1);group.add(halo);
  const uniforms={time:{value:0},selection:{value:0}};
  const shell=new T.Mesh(new T.SphereGeometry(3.05,64,48),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`varying vec3 vNormal; varying vec3 vPosition; varying vec3 vLocal; uniform float time;
      void main(){vec3 p=position*(1.0+0.018*sin(position.y*3.0+time*0.5)*cos(position.x*2.0-time*0.3));
      vec4 world=modelMatrix*vec4(p,1.0);vNormal=normalize(mat3(modelMatrix)*normal);vPosition=world.xyz;vLocal=p;
      gl_Position=projectionMatrix*viewMatrix*world;}`,
    fragmentShader:`varying vec3 vNormal; varying vec3 vPosition; varying vec3 vLocal; uniform float time; uniform float selection;
      void main(){vec3 n=normalize(vNormal),v=normalize(cameraPosition-vPosition);float facing=max(dot(n,v),0.0);
      float rim=pow(1.0-facing,2.8);float sheen=pow(max(dot(reflect(-normalize(vec3(-.5,.8,1.)),n),v),0.0),45.0);
      float flow=0.5+0.5*sin(vLocal.x*2.0+vLocal.y*1.8+time*.35);
      vec3 color=mix(vec3(.018,.065,.16),vec3(.05,.32,.51),flow*.55);
      color+=rim*vec3(.3,.8,1.0)+sheen*vec3(.7,.95,1.0);
      color+=.035*sin(vLocal.z*8.0+time)*vec3(.0,.3,.45);
      gl_FragColor=vec4(color,.37+rim*.48+sheen*.15);}`,
  }));group.add(shell);
  const shape=new T.Shape();
  [[-1.12,-1.2],[-1.12,1.2],[-.6,1.2],[.6,-.35],[.6,1.2],[1.12,1.2],[1.12,-1.2],[.58,-1.2],[-.6,.35],[-.6,-1.2]].forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));shape.closePath();
  const emblem=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.18,bevelEnabled:true,bevelThickness:.055,bevelSize:.055,bevelSegments:3,steps:1}),new T.MeshStandardMaterial({color:0xcaf5ff,emissive:0x3ea4bb,emissiveIntensity:.45,metalness:.65,roughness:.22}));
  emblem.position.z=2.48;emblem.rotation.z=-.1;group.add(emblem);
  const rings=[];
  for(let i=0;i<3;i++){
    const ring=new T.Mesh(new T.TorusGeometry(3.32+i*.22,.013,6,128),new T.MeshBasicMaterial({color:i===2?0x486fce:0x75ddff,transparent:true,opacity:i===2?.2:.35,depthWrite:false}));
    ring.rotation.set(.2+i*.55,.6+i*.5,.1+i*.2);group.add(ring);rings.push(ring);
  }
  return {group,shell,emblem,rings,uniforms};
}

export class ConsoleMenu {
  constructor(renderer,{activate,back,panelOpen,capturing,navigate=()=>{},onGamepad=()=>{}}){
    this.renderer=renderer;this.activate=activate;this.back=back;this.panelOpen=panelOpen;this.capturing=capturing;
    this.navigate=navigate;this.onGamepad=onGamepad;
    this.buttons=Array.from(document.querySelectorAll('[data-menu]'));this.selected=0;this.time=0;this.previousButtons=[];this.navigation=new DirectionRepeat();this.arcAngle=0;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('menu-orbit');svg.setAttribute('aria-hidden','true');this.orbit=document.createElementNS(svg.namespaceURI,'path');svg.append(this.orbit);document.querySelector('.console-nav').prepend(svg);
    this.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scene=new T.Scene();this.scene.background=new T.Color(0x000000);
    this.camera=new T.PerspectiveCamera(74.5,innerWidth/innerHeight,.1,140);this.camera.position.z=18;
    this.cellwall=new MenuCellwall(this.scene,this.camera);this.orb=makeOrb();this.scene.add(this.orb.group);
    this.scene.add(new T.AmbientLight(0x699dbf,2));const light=new T.DirectionalLight(0xb7efff,3);light.position.set(-5,8,12);this.scene.add(light);
    this.resize();window.addEventListener('resize',()=>this.resize());
    this.buttons.forEach((button,index)=>{
      button.addEventListener('pointermove',event=>{if(event.movementX||event.movementY)this.select(index);});button.addEventListener('focus',()=>this.select(index));
      button.addEventListener('click',()=>{if(!button.disabled){this.select(index);this.activate(button.dataset.menu);}});
    });
    window.addEventListener('keydown',event=>{
      if(!this.visible()||this.panelOpen())return;
      if(['ArrowUp','ArrowDown','Tab','Enter','Space'].includes(event.code)){
        event.preventDefault();event.stopImmediatePropagation();
        if(event.code==='ArrowUp'||event.code==='Tab'&&event.shiftKey)this.select((this.selected+this.buttons.length-1)%this.buttons.length,true);
        else if(event.code==='ArrowDown'||event.code==='Tab')this.select((this.selected+1)%this.buttons.length,true);
        else if(!event.repeat)this.buttons[this.selected].click();
      }
    },true);
    this.select(0);
  }
  visible(){return !document.body.classList.contains('booting')&&!document.querySelector('#welcome').classList.contains('hidden');}
  select(index,focus=false){
    if(index!==this.selected)this.navigate();
    this.dirty=true;
    this.selected=index;this.buttons.forEach((button,i)=>{button.classList.toggle('selected',i===index);button.setAttribute('aria-current',i===index?'true':'false');});
    document.querySelector('#menu-description').textContent=descriptions[this.buttons[index].dataset.menu];
    if(focus&&!this.buttons[index].disabled)this.buttons[index].focus({preventScroll:true});
    if(this.reducedMotion)this.updateLayout(0,true);
  }
  resize(){
    this.dirty=true;
    this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();
    const portrait=innerWidth/innerHeight<1.2;
    const projectionScale=Math.tan(T.MathUtils.degToRad(74.5/2))/Math.tan(T.MathUtils.degToRad(50/2));
    this.orb.group.position.set((portrait?0:-4.1)*projectionScale,(portrait?3.25:.5)*projectionScale,0);
    this.orb.group.scale.setScalar((portrait?.8:1)*projectionScale);
    this.updateLayout(0,true);
  }
  updateLayout(dt,snap=false){
    const middle=(this.buttons.length-1)/2,target=(middle-this.selected)*.105;
    this.arcAngle=snap||this.reducedMotion?target:T.MathUtils.lerp(this.arcAngle,target,1-Math.exp(-dt*14));
    if(Math.abs(this.arcAngle-target)<.0001)this.arcAngle=target;
    const w=innerWidth,h=innerHeight,portrait=w/h<1.2,key=`${w},${h},${this.arcAngle}`;if(this.layoutKey===key)return;this.layoutKey=key;
    const short=h<600&&!portrait,rowHeight=short?40:portrait?Math.min(58,Math.max(42,h*.062)):66;
    const cx=portrait?-w*.18:w*.347,cy=portrait?h*.655:h*(short?.50:.46),rx=portrait?w*.35:w*.19,ry=portrait?h*.49:h*.41;
    const step=portrait?.155:short?.31:.29,turn=this.arcAngle*(portrait?.45:short?.67:1);
    const point=angle=>({x:cx+Math.cos(angle)*rx,y:cy+Math.sin(angle)*ry});
    for(let i=0;i<this.buttons.length;i++){
      const p=point((i-middle)*step+turn),left=p.x+(portrait?34:44),width=Math.min(portrait?w*.69:Math.min(510,w*.35),w-left-(portrait?20:w*.055));
      this.buttons[i].style.setProperty('--arc-x',`${left}px`);this.buttons[i].style.setProperty('--arc-y',`${p.y-rowHeight/2}px`);this.buttons[i].style.width=`${width}px`;this.buttons[i].style.height=`${rowHeight}px`;
    }
    const a=point(-middle*step+turn-.13),b=point(middle*step+turn+.13);
    this.orbit.setAttribute('d',`M ${a.x} ${a.y} A ${rx} ${ry} 0 0 1 ${b.x} ${b.y}`);
  }
  pollGamepad(skipActions=false){
    const pad=getGamepad();
    if(this.padConnected!==!!pad){
      this.padConnected=!!pad;
      document.querySelector('#menu-input-hint').innerHTML=pad?'<kbd>↑</kbd><kbd>↓</kbd> NAVIGATE <kbd>A / ✕</kbd> SELECT':matchMedia('(pointer: coarse)').matches?'TAP TO SELECT':'<kbd>↑</kbd><kbd>↓</kbd> NAVIGATE <kbd>ENTER</kbd> SELECT';
    }
    if(!pad){this.previousButtons=[];this.navigation.reset();return;}
    const down=i=>buttonDown(pad,i),pressed=i=>down(i)&&!this.previousButtons[i];
    if(this.visible()&&document.hasFocus()&&!document.hidden&&!this.capturing()&&!skipActions){
      if(!this.panelOpen()){
        const vertical=Math.abs(pad.axes[1]||0)>.55?pad.axes[1]:(pad.axes[7]||0);
        const axis=down(12)||down(13)?Number(down(13))-Number(down(12)):Math.abs(vertical)>.55?Math.sign(vertical):0;
        const movement=this.navigation.read(axis);
        if(movement||pressed(0))this.onGamepad();
        if(movement){let next=this.selected;for(let i=0;i<this.buttons.length;i++){next=(next+movement+this.buttons.length)%this.buttons.length;if(!this.buttons[next].disabled)break;}this.select(next);}
        if(pressed(0))this.buttons[this.selected].click();
      }else this.navigation.reset();
    }else this.navigation.reset();
    this.previousButtons=pad.buttons.map(button=>button.pressed||button.value>.5);
  }
  render(dt,animate=true){
    this.cellwall.update(dt,!this.reducedMotion&&animate);
    if(!this.reducedMotion&&animate)this.time+=dt;
    this.orb.uniforms.time.value=this.time;
    this.orb.group.rotation.y=Math.sin(this.time*.25)*.08;this.orb.group.rotation.z=Math.sin(this.time*.18)*.025;
    this.orb.emblem.rotation.y=Math.sin(this.time*.25)*.1;
    this.orb.rings.forEach((ring,i)=>{ring.rotation.z+=this.reducedMotion||!animate?0:dt*.025*(i%2?-1:1);});
    this.renderer.render(this.scene,this.camera);
    this.dirty=false;
  }
}
