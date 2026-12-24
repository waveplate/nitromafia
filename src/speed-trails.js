import * as T from 'three';

const COUNT=48,LIFETIME=.27;
export class SpeedTrails{
  constructor(scene){
    this.history=Array.from({length:COUNT},()=>({time:0,points:[new T.Vector3(),new T.Vector3()]}));this.cursor=0;this.count=0;this.level=0;
    this.origins=[];
    this.points=[new T.Vector3(),new T.Vector3()];this.tangent=new T.Vector3();this.view=new T.Vector3();this.side=new T.Vector3();
    this.positions=new Float32Array(COUNT*2*2*3);this.uv=new Float32Array(COUNT*2*2*2);
    const indices=[];for(let wheel=0;wheel<2;wheel++)for(let i=0;i<COUNT-1;i++){const a=(wheel*COUNT+i)*2;indices.push(a,a+1,a+2,a+2,a+1,a+3);}
    this.geometry=new T.BufferGeometry();this.geometry.setAttribute('position',new T.BufferAttribute(this.positions,3).setUsage(T.DynamicDrawUsage));this.geometry.setAttribute('uv',new T.BufferAttribute(this.uv,2).setUsage(T.DynamicDrawUsage));this.geometry.setIndex(indices);
    this.material=new T.ShaderMaterial({uniforms:{power:{value:0},time:{value:0}},transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,blending:T.AdditiveBlending,
      vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float power;uniform float time;varying vec2 vUv;
        void main(){float x=abs(vUv.x*2.-1.),t=vUv.y;
          float edge=pow(max(0.,1.-x),1.3),tail=pow(max(0.,1.-t),1.4);
          vec3 color=mix(vec3(.35,.7,2.4),vec3(1.1,.12,2.5),smoothstep(.1,.75,t));
          color=mix(color,vec3(2.5,2.8,3.2),pow(max(0.,1.-x),10.)*(1.-t*.45));
          float strands=.8+.2*sin(vUv.x*65.+t*27.-time*15.);
          gl_FragColor=vec4(color,edge*tail*strands*power*.85);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh=new T.Mesh(this.geometry,this.material);this.mesh.name='TopSpeedWheelTrails';this.mesh.frustumCulled=false;this.mesh.visible=false;scene.add(this.mesh);
  }
  clear(){this.count=0;this.level=0;this.mesh.visible=false;}
  alignWithWheels(wheels,car){
    this.origins=[];car.updateWorldMatrix(true,true);
    const inverse=new T.Matrix4().copy(car.matrixWorld).invert();
    for(const wheel of wheels.filter(wheel=>/\bB[RL]\b/.test(wheel.name))){
      let tread;wheel.traverse(node=>{if(node.isMesh&&/Tread/i.test(node.name))tread=node;});if(!tread)continue;
      if(!tread.geometry.boundingBox)tread.geometry.computeBoundingBox();
      const relative=new T.Matrix4().multiplyMatrices(inverse,tread.matrixWorld),box=tread.geometry.boundingBox.clone().applyMatrix4(relative),origin=box.getCenter(new T.Vector3());
      origin.z=box.min.z+.8;this.origins.push(origin);
    }
    this.clear();
  }
  frame(index){return this.history[(this.cursor-1-index+COUNT*2)%COUNT];}
  update(time,speed,enabled,car,camera,dt){
    if(!enabled||this.origins.length!==2){this.clear();return;}
    const target=T.MathUtils.smoothstep(speed,2200,2290);this.level=T.MathUtils.damp(this.level,target,target>.1?15:8,Math.min(.1,dt));
    if(this.level<.002&&target===0){this.clear();return;}
    for(let wheel=0;wheel<2;wheel++)this.points[wheel].copy(this.origins[wheel]).applyQuaternion(car.quaternion).add(car.position);
    if(this.count&&this.points[0].distanceToSquared(this.frame(0).points[0])>650*650)this.clear();
    const frame=this.history[this.cursor];frame.time=time;for(let wheel=0;wheel<2;wheel++)frame.points[wheel].copy(this.points[wheel]);this.cursor=(this.cursor+1)%COUNT;this.count=Math.min(COUNT,this.count+1);
    this.mesh.visible=this.count>1;this.material.uniforms.power.value=this.level;this.material.uniforms.time.value=time;
    for(let wheel=0;wheel<2;wheel++)for(let i=0;i<COUNT;i++){
      const frame=this.frame(Math.min(i,this.count-1)),point=frame.points[wheel],age=T.MathUtils.clamp((time-frame.time)/LIFETIME,0,1);
      const newer=this.frame(Math.max(0,Math.min(i-1,this.count-1))).points[wheel],older=this.frame(Math.min(i+1,this.count-1)).points[wheel];
      this.tangent.subVectors(newer,older);this.view.subVectors(camera.position,point);this.side.crossVectors(this.tangent,this.view).normalize().multiplyScalar(5.5*(1-age*.7));
      for(let edge=0;edge<2;edge++){
        const vertex=(wheel*COUNT+i)*2+edge,sign=edge?1:-1;this.positions[vertex*3]=point.x+this.side.x*sign;this.positions[vertex*3+1]=point.y+this.side.y*sign;this.positions[vertex*3+2]=point.z+this.side.z*sign;
        this.uv[vertex*2]=edge;this.uv[vertex*2+1]=age;
      }
    }
    this.geometry.attributes.position.needsUpdate=true;this.geometry.attributes.uv.needsUpdate=true;
  }
}
