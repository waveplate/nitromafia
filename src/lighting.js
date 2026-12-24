import * as T from 'three';

function skyTexture(twilight,night=false){
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024;
  const ctx=canvas.getContext('2d'),gradient=ctx.createLinearGradient(0,0,0,1024);
  const stops=night?[[0,'#020610'],[.28,'#09152e'],[.44,'#1c2b45'],[.5,'#35435d'],[.56,'#111d30'],[1,'#08121c']]:twilight?[[0,'#070e25'],[.28,'#28335d'],[.44,'#755675'],[.5,'#dea18c'],[.56,'#374354'],[1,'#162831']]:[[0,'#3993d9'],[.3,'#82c8f0'],[.5,'#e0f0f3'],[.55,'#c3d8c0'],[1,'#a0bd97']];
  for(const [offset,color] of stops)gradient.addColorStop(offset,color);
  ctx.fillStyle=gradient;ctx.fillRect(0,0,2048,1024);
  if(twilight){
    let seed=521;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let i=0;i<310;i++){const x=random()*2048,y=random()*370,size=.5+random()*1.2;ctx.fillStyle=`rgba(208,224,255,${(.2+random()*.6)*(1-y/450)})`;ctx.fillRect(x,y,size,size);}
    const glow=ctx.createRadialGradient(1480,180,4,1480,180,100);glow.addColorStop(0,'#dbe5ff4d');glow.addColorStop(1,'#cddfff00');ctx.fillStyle=glow;ctx.fillRect(1380,80,200,200);
    ctx.fillStyle='#d9e4f5';ctx.beginPath();ctx.arc(1480,180,9,0,Math.PI*2);ctx.fill();
  }
  for(let i=0;i<12;i++){
    const x=(i*317+70)%2048,y=210+(i*71)%205;
    for(let j=0;j<7;j++){
      const cx=x+(j-3)*24,cy=y-Math.sin(j*1.7+i)*10,cloud=ctx.createRadialGradient(cx,cy,3,cx,cy,75);
      cloud.addColorStop(0,night?'#52678330':twilight?'#bba1c47a':'#ffffffa8');cloud.addColorStop(.55,night?'#364c6c18':twilight?'#be90ab3d':'#ffffff70');cloud.addColorStop(1,'#ffffff00');
      ctx.save();ctx.translate(cx,cy);ctx.scale(1,.38);ctx.translate(-cx,-cy);ctx.fillStyle=cloud;ctx.fillRect(cx-80,cy-80,160,160);ctx.restore();
    }
  }
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.mapping=T.EquirectangularReflectionMapping;return texture;
}

function floodlights(scene){
  const group=new T.Group();group.name='TwilightFloodlights';group.userData.scenery=true;group.userData.twilight=true;
  const frame=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color:0x394a5c,roughness:.6,metalness:.4}),12);
  const lamps=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:0xcce3ff,toneMapped:false}),6),matrix=new T.Matrix4();
  let index=0;
  for(const sign of [-1,1])for(const y of [-3700,0,3700]){
    matrix.makeScale(30,30,2440);matrix.setPosition(sign*4550,y,1220);frame.setMatrixAt(index*2,matrix);
    matrix.makeScale(100,410,110);matrix.setPosition(sign*4550,y,2465);frame.setMatrixAt(index*2+1,matrix);
    matrix.makeScale(5,370,75);matrix.setPosition(sign*4498,y,2460);lamps.setMatrixAt(index++,matrix);
  }
  for(const mesh of [frame,lamps]){mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);}
  scene.add(group);
}

export function makeOutdoorEnvironment(scene,renderer){
  const cache=new Map(),hills=[];
  const ground=new T.Mesh(new T.PlaneGeometry(100000,100000),new T.MeshStandardMaterial({color:0x8daf79,roughness:1}));ground.position.z=-45;scene.add(ground);
  const geometry=new T.SphereGeometry(1,24,10);
  for(let i=0;i<14;i++){
    const angle=i/14*Math.PI*2,distance=19000+(i%3)*2000;
    const hill=new T.Mesh(geometry,new T.MeshStandardMaterial({color:i%2?0x8cac94:0x7ea594,roughness:1}));
    hill.position.set(Math.cos(angle)*distance,Math.sin(angle)*distance,-300);hill.scale.set(5000+i%4*900,4500,1600+(i%3)*600);
    hill.userData.scenery=true;scene.add(hill);hills.push(hill);
  }
  floodlights(scene);
  scene.backgroundRotation.x=scene.environmentRotation.x=Math.PI/2;scene.fog=new T.Fog(0xcfe4de,10000,34000);
  return {
    theme:null,texture:null,
    setTheme(theme){
      if(this.theme===theme)return;
      const night=theme==='night',twilight=theme!=='day';
      if(!cache.has(theme)){
        const sky=skyTexture(twilight,night),pmrem=new T.PMREMGenerator(renderer);
        cache.set(theme,{sky,environment:pmrem.fromEquirectangular(sky)});pmrem.dispose();
      }
      const current=cache.get(theme);this.theme=theme;this.texture=current.environment.texture;scene.background=current.sky;
      scene.environmentIntensity=night?.5:twilight?.7:.55;scene.fog.color.setHex(night?0x182337:twilight?0x394361:0xcfe4de);ground.material.color.setHex(night?0x182233:twilight?0x293444:0x8daf79);
      hills.forEach((hill,i)=>hill.material.color.setHex(twilight?(i%2?0x424558:0x373e53):(i%2?0x8cac94:0x7ea594)));
    },
  };
}
