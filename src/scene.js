import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeFenceMaterial, buildOutdoorArena } from './arena-visuals.js';
import { makeOutdoorEnvironment } from './lighting.js';
import { Antialias } from './antialias.js';
import { BoostPads } from './boost-pads.js';
import { Exhaust } from './exhaust.js';
import { SpeedTrails } from './speed-trails.js';
import { GoalExplosion } from './goal-explosion.js';
import { GRAPHICS_PRESETS } from './graphics.js';
import { ChaseCamera } from './chase-camera.js';
import { DemolitionExplosions } from './demolition-explosion.js';
import { Grass } from './grass.js';
import { localAssets } from './local-assets.js';
import { makePracticeCar } from './practice-car.js';

const basic=(color,extra={})=>new T.MeshBasicMaterial({color,...extra});
const standard=(color,extra={})=>new T.MeshStandardMaterial({color,roughness:.72,metalness:.15,...extra});
function ring(parent,radius,width,color,z=1){const mesh=new T.Mesh(new T.RingGeometry(radius-width/2,radius+width/2,64),basic(color,{side:T.DoubleSide,transparent:true,opacity:.8}));mesh.position.z=z;parent.add(mesh);return mesh;}
function fieldTexture(){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1024;const c=canvas.getContext('2d');
  const pixels=c.createImageData(1024,1024);let seed=947;
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const stripe=Math.floor(y/64)%2,grain=(seed/4294967296-.5)*10,blade=(x%3===0?2:0),offset=(y*1024+x)*4;
    pixels.data[offset]=37+stripe*9+grain;pixels.data[offset+1]=104+stripe*14+grain+blade;pixels.data[offset+2]=55+stripe*10+grain;pixels.data[offset+3]=255;
  }
  c.putImageData(pixels,0,0);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8;return texture;
}
function makeCar(scene){
  const car=new T.Group();car.name='OctanePhysicsRoot';
  return {car,wheels:[],exhaust:new Exhaust(car),trails:new SpeedTrails(scene),loaded:false};
}
function makeBall(){
  const group=new T.Group();group.add(new T.Mesh(new T.SphereGeometry(91.25,24,16),standard(0xe0e4ce,{metalness:.25,roughness:.48})));
  group.add(new T.LineSegments(new T.EdgesGeometry(new T.IcosahedronGeometry(92,1),1),new T.LineBasicMaterial({color:0x46534b})));
  const attribute=new T.IcosahedronGeometry(93,0).getAttribute('position'),points=[],seen=new Set();
  for(let i=0;i<attribute.count;i++){const v=new T.Vector3().fromBufferAttribute(attribute,i),key=v.toArray().join(',');if(!seen.has(key)){seen.add(key);points.push(v);}}
  const patches=new T.InstancedMesh(new T.CircleGeometry(22,5),standard(0x263630),points.length),matrix=new T.Matrix4(),q=new T.Quaternion(),axis=new T.Vector3(0,0,1);
  points.forEach((v,index)=>{q.setFromUnitVectors(axis,v.clone().normalize());matrix.makeRotationFromQuaternion(q);matrix.setPosition(v);patches.setMatrixAt(index,matrix);});patches.instanceMatrix.needsUpdate=true;patches.computeBoundingSphere();group.add(patches);return group;
}

export class GameScene{
  constructor(canvas,graphics={}){
    this.graphics={...GRAPHICS_PRESETS.balanced,...graphics};
    this.renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.25)*this.graphics.renderScale);this.renderer.setSize(innerWidth,innerHeight);
    this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1;
    this.scene=new T.Scene();this.skyEnvironment=makeOutdoorEnvironment(this.scene,this.renderer);
    this.horizontalFov=105;this.camera=new T.PerspectiveCamera(75,innerWidth/innerHeight,5,40000);this.camera.up.set(0,0,1);this.setFov(105);
    this.previewCamera=this.camera.clone();this.previewAnchor=new T.Vector3();this.previewPreviousAnchor=new T.Vector3();this.previewDelta=new T.Vector3();
    this.previewViewport=document.querySelector('#exhaust-preview-viewport');
    this.previewOrbit=new OrbitControls(this.previewCamera,this.previewViewport);this.previewOrbit.enabled=false;this.previewOrbit.enableDamping=true;this.previewOrbit.dampingFactor=.12;this.previewOrbit.minDistance=100;this.previewOrbit.maxDistance=1800;this.previewOrbit.minPolarAngle=.005;this.previewOrbit.maxPolarAngle=Math.PI-.005;
    const resetPreview=document.querySelector('#exhaust-preview-reset');resetPreview.addEventListener('pointerdown',event=>event.stopPropagation());resetPreview.addEventListener('click',()=>this.resetExhaustPreviewView());
    this.hemisphere=new T.HemisphereLight(0xd8edff,0x54794b,2);this.scene.add(this.hemisphere);
    this.sun=new T.DirectionalLight(0xfff4da,3);this.scene.add(this.sun);
    this.fill=new T.DirectionalLight(0x8ad1ee,1);this.scene.add(this.fill);
    this.collision=[];this.padMeshes=[];this.carVisual=makeCar(this.scene);this.scene.add(this.carVisual.car);this.ball=makeBall();this.scene.add(this.ball);
    this.carShadow=this.makeShadow(80,60,.4);this.ballShadow=this.makeShadow(90,90,.35);this.ballRing=ring(this.scene,120,5,0xe4efd7,3);
    this.goalExplosion=new GoalExplosion(this.scene);this.goalScored=false;
    this.demolitions=new DemolitionExplosions(this.scene);
    this.previous=new Float32Array(256);this.current=new Float32Array(256);this.remotePrevious=Array.from({length:3},()=>new Float32Array(24));this.remoteCurrent=Array.from({length:3},()=>new Float32Array(24));this.previousOpponent=this.remotePrevious[0];this.currentOpponent=this.remoteCurrent[0];this.remoteVisuals=[];this.labelPoint=new T.Vector3();this.valid=false;
    this.chaseCamera=new ChaseCamera(this.camera,this.collision);
    this.camDirection=this.chaseCamera.direction;
    this.basisX=new T.Vector3();this.basisY=new T.Vector3();this.basisZ=new T.Vector3();this.matrix=new T.Matrix4();this.previousQuaternion=new T.Quaternion();this.nextQuaternion=new T.Quaternion();this.spinQuaternion=new T.Quaternion();this.spinAxis=new T.Vector3(0,1,0);
    this.fenceMaterial=makeFenceMaterial();this.turfTexture=fieldTexture();buildOutdoorArena(this.scene,this.collision,this.fenceMaterial,this.turfTexture);
    this.grass=new Grass(this.scene,this.turfTexture);
    this.antialias=new Antialias(this.renderer,this.scene,this.camera);
    this.applyGraphics(this.graphics);
    window.addEventListener('resize',()=>this.resize());
  }
  makeShadow(x,y,opacity){const mesh=new T.Mesh(new T.CircleGeometry(1,24),basic(0x020b10,{transparent:true,opacity,depthWrite:false}));mesh.scale.set(x,y,1);mesh.position.z=1.4;this.scene.add(mesh);return mesh;}
  resize(){this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.25)*this.graphics.renderScale);this.renderer.setSize(innerWidth,innerHeight);this.camera.aspect=innerWidth/innerHeight;this.setFov(this.horizontalFov);this.updateExhaustPreviewView();this.antialias?.resize();}
  setExhaustPreview(enabled){
    const changed=this.exhaustPreviewActive!==!!enabled;this.exhaustPreviewActive=!!enabled;this.previewOrbit.enabled=this.exhaustPreviewActive;
    if(this.exhaustPreviewActive){if(changed)this.resetExhaustPreviewView();this.updateExhaustPreviewView();}
    else this.previewCamera.clearViewOffset();
  }
  resetExhaustPreviewView(){
    const car=this.carVisual.car;
    const damping=this.previewOrbit.enableDamping;this.previewOrbit.enableDamping=false;this.previewOrbit.update();
    this.previewAnchor.set(-45,0,10).applyQuaternion(car.quaternion).add(car.position);this.previewPreviousAnchor.copy(this.previewAnchor);
    this.previewOrbit.target.copy(this.previewAnchor);this.previewCamera.position.set(-310,-290,165).applyQuaternion(car.quaternion).add(car.position);this.previewCamera.up.set(0,0,1);this.previewOrbit.update();this.previewOrbit.enableDamping=damping;this.updateExhaustPreviewView();
  }
  updateExhaustPreviewView(){
    if(!this.exhaustPreviewActive)return;const rect=this.previewViewport.getBoundingClientRect();if(!rect.width||!rect.height)return;
    this.previewCamera.setViewOffset(innerWidth,innerHeight,innerWidth/2-(rect.left+rect.width/2),innerHeight/2-(rect.top+rect.height/2),innerWidth,innerHeight);
  }
  updateExhaustPreviewCamera(dt){
    const car=this.carVisual.car;this.previewAnchor.set(-45,0,10).applyQuaternion(car.quaternion).add(car.position);this.previewDelta.subVectors(this.previewAnchor,this.previewPreviousAnchor);
    this.previewOrbit.target.add(this.previewDelta);this.previewCamera.position.add(this.previewDelta);this.previewPreviousAnchor.copy(this.previewAnchor);this.previewOrbit.update(dt);this.updateExhaustPreviewView();
  }
  applyGraphics(config){
    const oldScale=this.graphics.renderScale;Object.assign(this.graphics,config);
    this.grass.setEnabled(!!this.graphics.grass);
    const theme=this.matchLighting?.timeOfDay||this.graphics.timeOfDay,night=theme==='night',twilight=theme!=='day',brightness=T.MathUtils.clamp(this.matchLighting?.brightness??1,.35,1.8);this.skyEnvironment.setTheme(theme);
    this.scene.environment=this.graphics.reflections?this.skyEnvironment.texture:null;
    this.hemisphere.color.setHex(twilight?0xacc8ff:0xd8edff);this.hemisphere.groundColor.setHex(twilight?0x24324c:0x54794b);this.hemisphere.intensity=(night?.85:twilight?1.25:2)*brightness;
    this.sun.color.setHex(twilight?0xffac86:0xfff4da);this.sun.intensity=twilight?.8:3;this.sun.position.set(twilight?-7000:-3000,twilight?2000:-2500,twilight?1300:9000);
    this.fill.color.setHex(twilight?0xbcd6ff:0x8ad1ee);this.fill.intensity=twilight?2.1:1;this.fill.position.set(3000,3000,twilight?5500:3500);
    this.sun.intensity=(night?.15:this.sun.intensity)*brightness;this.fill.intensity*=brightness;this.scene.environmentIntensity=(night?.5:twilight?.7:.55)*brightness;this.scene.backgroundIntensity=Math.sqrt(brightness);
    this.fenceMaterial.userData.detail.value=!!this.graphics.fenceDetail;
    const anisotropy=this.graphics.preset==='performance'?2:this.graphics.carLighting==='full'?8:4;
    if(this.turfTexture.anisotropy!==anisotropy){this.turfTexture.anisotropy=anisotropy;this.turfTexture.needsUpdate=true;}
    this.scene.traverse(node=>{
      if(node.userData.scenery)node.visible=!!this.graphics.scenery&&(!node.userData.twilight||twilight);
      if(node.userData.fullMaterial)node.material=this.graphics.carLighting==='full'?node.userData.fullMaterial:node.userData.fastMaterial;
    });
    if(oldScale!==this.graphics.renderScale)this.resize();
    this.antialias.setMode(this.graphics.antialias||'off');
  }
  setMatchLighting(lighting){this.matchLighting=lighting;this.applyGraphics(this.graphics);}
  configureExhaust(config){for(const visual of [this.carVisual,...this.remoteVisuals])visual.exhaust.configure(config);}
  orbitExhaust(x,y,zoom,dt){
    if(!this.exhaustPreviewActive)return false;
    if(x||y||zoom){const offset=this.previewCamera.position.clone().sub(this.previewOrbit.target),spherical=new T.Spherical().setFromVector3(offset.clone().applyAxisAngle(new T.Vector3(1,0,0),-Math.PI/2));spherical.theta-=x*dt*2;spherical.phi=T.MathUtils.clamp(spherical.phi+y*dt*2,.02,Math.PI-.02);spherical.radius=T.MathUtils.clamp(spherical.radius*Math.exp(zoom*dt*1.8),100,1800);offset.setFromSpherical(spherical).applyAxisAngle(new T.Vector3(1,0,0),Math.PI/2);this.previewCamera.position.copy(this.previewOrbit.target).add(offset);this.previewOrbit.update();}return true;
  }
  async loadArena(){
    const response=await fetch('/arena.json');if(!response.ok)throw new Error('Arena geometry could not load.');
    for(const {vertices,indices} of await response.json()){
      const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
      const mesh=new T.Mesh(geometry,this.fenceMaterial);this.scene.add(mesh);this.collision.push(mesh);
    }
    this.scene.updateMatrixWorld(true);
  }
  attachModel(visual,model){
    model.traverse(node=>{
      if(node.isMesh){
        const full=node.material.clone();node.userData.fullMaterial=full;
        node.userData.fastMaterial=new T.MeshLambertMaterial({name:full.name,color:full.color,map:full.map,emissive:full.emissive||0x000000,transparent:full.transparent,opacity:full.opacity,side:full.side});
        node.material=this.graphics.carLighting==='full'?full:node.userData.fastMaterial;
        if(full.map)full.map.anisotropy=2;
      }else if(/^Dieci.*(?:FR|FL|BR|BL)/.test(node.name)){
        node.userData.restQuaternion=node.quaternion.clone();node.userData.spin=0;node.userData.spinSign=/(?:FL|BL)/.test(node.name)?-1:1;visual.wheels.push(node);
      }
    });
    visual.car.add(model);visual.trails.alignWithWheels(visual.wheels,visual.car);visual.loaded=true;
  }
  async loadCar(){
    let model;
    if(localAssets.carModel){const gltf=await new GLTFLoader().loadAsync('/models/octane.glb');model=gltf.scene;model.name='OctaneModel';model.rotation.x=Math.PI/2;model.position.set(6.5,0,-15.3);}
    else model=makePracticeCar();
    this.chaseCamera.setCarBounds(model);
    this.modelTemplate=model.clone(true);this.attachModel(this.carVisual,model);this.scene.updateMatrixWorld(true);
  }
  setMultiplayer(enabled,team=0,roster=[],playerIndex=team){
    if(!enabled)this.demolitions.clear();
    const slots=roster.length?roster.map(p=>p.index).filter(i=>i!==playerIndex):[1-team];
    if(enabled)for(let i=this.remoteVisuals.length;i<slots.length;i++){
      const visual=makeCar(this.scene);this.attachModel(visual,this.modelTemplate.clone(true));this.scene.add(visual.car);visual.shadow=this.makeShadow(80,60,.4);
      visual.label=document.createElement('span');visual.label.className='player-nameplate';visual.label.hidden=true;document.body.append(visual.label);this.remoteVisuals.push(visual);
    }
    this.multiplayer=enabled;this.remoteCount=enabled?slots.length:0;this.opponentVisual=this.remoteVisuals[0];this.opponentShadow=this.opponentVisual?.shadow;
    const tint=(visual,color)=>visual.car.traverse(node=>{if(node.userData.fullMaterial?.name==='Octane_Body'){node.userData.fullMaterial.color.setHex(color);node.userData.fastMaterial.color.setHex(color);}});
    tint(this.carVisual,!enabled||team===0?0x2868ed:0xff822f);
    this.remoteVisuals.forEach((visual,i)=>{
      visual.car.visible=visual.shadow.visible=enabled&&i<slots.length;visual.label.hidden=true;
      if(!visual.car.visible){visual.trails.clear();return;}
      const info=roster.find(p=>p.index===slots[i]);visual.label.textContent=info?.name||'Opponent';visual.label.dataset.team=String(info?.team??1-team);tint(visual,(info?.team??1-team)===0?0x2868ed:0xff822f);
    });
  }
  async prepare(){
    if(!this.padMeshes.length)this.makePads(this.current);await this.renderer.compileAsync(this.scene,this.camera);
    const target=new T.WebGLRenderTarget(64,64),previous=this.renderer.getRenderTarget();
    try{this.renderer.setRenderTarget(target);this.render(0,1,{started:true,ballCam:true,snap:true,time:0});}finally{this.renderer.setRenderTarget(previous);target.dispose();}
  }
  setState(state,snap=false){if(!this.valid||snap){this.current.set(state);this.previous.set(state);this.valid=true;}else{this.previous.set(this.current);this.current.set(state);}}
  celebrateGoal(position,team=0){this.goalScored=true;this.goalExplosion.trigger(position,team);}
  clearGoal(){this.goalScored=false;this.goalExplosion.clear();}
  setReplay(enabled){
    if(this.replaying===enabled)return;
    this.replaying=enabled;this.clearGoal();this.demolitions.clear();
    this.carVisual.trails.clear();for(const visual of this.remoteVisuals)visual.trails.clear();
  }
  setNetworkState(a,b,otherA,otherB,othersA=[otherA],othersB=[otherB]){this.previous.set(a);this.current.set(b);for(let i=0;i<3;i++){if(othersA?.[i])this.remotePrevious[i].set(othersA[i]);if(othersB?.[i])this.remoteCurrent[i].set(othersB[i]);}this.valid=true;}
  setFov(value){this.horizontalFov=value;this.camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(value)/2)/this.camera.aspect));this.camera.updateProjectionMatrix();if(this.previewCamera){this.previewCamera.aspect=this.camera.aspect;this.previewCamera.fov=this.camera.fov;this.previewCamera.updateProjectionMatrix();}}
  setCameraSettings(settings){Object.assign(this.chaseCamera.settings,settings);}
  makePads(state){this.boostPads=new BoostPads(this.scene,state);this.padMeshes=this.boostPads.pads;}
  rotation(data,offset,result){
    this.basisX.set(data[offset],data[offset+1],data[offset+2]);this.basisY.set(data[offset+3],data[offset+4],data[offset+5]);this.basisZ.set(data[offset+6],data[offset+7],data[offset+8]);
    this.matrix.makeBasis(this.basisX,this.basisY,this.basisZ);return result.setFromRotationMatrix(this.matrix);
  }
  transform(object,previous,current,offset,rotationOffset,alpha){
    object.position.set(T.MathUtils.lerp(previous[offset],current[offset],alpha),T.MathUtils.lerp(previous[offset+1],current[offset+1],alpha),T.MathUtils.lerp(previous[offset+2],current[offset+2],alpha));
    this.rotation(previous,rotationOffset,this.previousQuaternion);this.rotation(current,rotationOffset,this.nextQuaternion);object.quaternion.copy(this.previousQuaternion).slerp(this.nextQuaternion,alpha);
  }
  animateCar(visual,state,dt,time){
    if(this.graphics.effects){const speed=state[12]*state[3]+state[13]*state[4]+state[14]*state[5];for(const wheel of visual.wheels){wheel.userData.spin+=speed*dt/13*wheel.userData.spinSign;this.spinQuaternion.setFromAxisAngle(this.spinAxis,wheel.userData.spin);wheel.quaternion.copy(wheel.userData.restQuaternion).multiply(this.spinQuaternion);}}
    visual.exhaust.update(time,!!state[19],this.graphics.effects,dt);
    visual.trails.update(time,Math.hypot(state[12],state[13],state[14]),this.graphics.effects&&visual.car.visible,visual.car,this.camera,dt);
  }
  render(dt,alpha,{started=false,ballCam=true,rear=false,lookX=0,lookY=0,snap=false,time=0,replayTeam=0}={}){
    const s=this.current;
    if(this.valid){
      if(!this.padMeshes.length)this.makePads(s);
      this.transform(this.carVisual.car,this.previous,s,0,3,alpha);this.transform(this.ball,this.previous,s,20,23,alpha);
      const car=this.carVisual.car,ball=this.ball;
      car.visible=!s[41];this.carShadow.visible=car.visible;
      this.carShadow.position.set(car.position.x,car.position.y,1.4);this.carShadow.rotation.z=Math.atan2(s[4],s[3]);this.carShadow.material.opacity=.4*Math.max(.1,1-car.position.z/1800);
      this.ballShadow.position.set(ball.position.x,ball.position.y,1.6);this.ballShadow.scale.set(90+ball.position.z*.025,90+ball.position.z*.025,1);this.ballShadow.material.opacity=.35*Math.max(.1,1-ball.position.z/2200);
      this.ballRing.position.set(ball.position.x,ball.position.y,3);this.ballRing.material.opacity=.2+Math.min(.45,ball.position.z/2000);
      this.animateCar(this.carVisual,s,dt,time);this.boostPads.update(s,time,this.graphics.effects);this.goalExplosion.update(dt,this.graphics.effects);
      this.ball.visible=this.ballShadow.visible=this.ballRing.visible=!this.goalScored;
      if(this.multiplayer)for(let i=0;i<this.remoteCount;i++){
        const visual=this.remoteVisuals[i],current=this.remoteCurrent[i],previous=this.remotePrevious[i];
        visual.car.visible=!current[23];visual.shadow.visible=visual.car.visible;
        this.transform(visual.car,previous,current,0,3,alpha);this.animateCar(visual,current,dt,time);
        visual.shadow.position.set(visual.car.position.x,visual.car.position.y,1.5);visual.shadow.rotation.z=Math.atan2(current[4],current[3]);
      }
      if(started&&!this.exhaustPreviewActive){
        const focus=this.goalScored?this.goalExplosion.group.position:ball.position;
        if(this.replaying){
          this.replayPosition??=new T.Vector3();
          this.replayPosition.set(T.MathUtils.clamp(focus.x+(focus.x>0?-1500:1500),-3500,3500),T.MathUtils.clamp(focus.y+(replayTeam===0?-2000:2000),-4500,4500),T.MathUtils.clamp(focus.z+1000,650,1800));
          this.camera.position.lerp(this.replayPosition,snap?1:1-Math.exp(-dt*5));this.camera.up.set(0,0,1);this.camera.lookAt(focus);
        }else this.chaseCamera.update(dt,car,s,focus,{ballCam,rear,lookX,lookY,snap});
      }
    }
    if(this.exhaustPreviewActive)this.updateExhaustPreviewCamera(dt);
    const renderCamera=this.exhaustPreviewActive?this.previewCamera:this.camera;
    this.grass.update(renderCamera);
    this.carVisual.exhaust.updateView(renderCamera,dt);
    if(this.multiplayer)for(let index=0;index<this.remoteCount;index++)this.remoteVisuals[index].exhaust.updateView(renderCamera,dt);
    this.demolitions.update(dt,this.graphics.effects);
    if(this.multiplayer&&!this.exhaustPreviewActive)for(let i=0;i<this.remoteCount;i++){const visual=this.remoteVisuals[i];this.labelPoint.copy(visual.car.position);this.labelPoint.z+=65;this.labelPoint.project(this.camera);const visible=visual.car.visible&&this.labelPoint.z>-1&&this.labelPoint.z<1&&Math.abs(this.labelPoint.x)<1.05&&Math.abs(this.labelPoint.y)<1.05;visual.label.hidden=!visible;if(visible)visual.label.style.transform=`translate(${(this.labelPoint.x*.5+.5)*innerWidth}px,${(-this.labelPoint.y*.5+.5)*innerHeight}px) translate(-50%,-100%)`;}
    this.antialias.render(this.exhaustPreviewActive?this.previewCamera:this.camera);
  }
}
