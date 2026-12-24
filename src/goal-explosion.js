import * as T from 'three';

export class GoalExplosion{
  constructor(scene){
    this.group=new T.Group();this.group.name='GoalExplosion';this.group.visible=false;scene.add(this.group);this.age=Infinity;
    this.color=new T.Color();this.white=new T.Color(0xffffff);
    this.flash=new T.Mesh(new T.SphereGeometry(1,24,16),new T.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));this.group.add(this.flash);
    this.rings=[];
    for(let i=0;i<2;i++){
      const ring=new T.Mesh(new T.RingGeometry(.94,1,96),new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}));
      if(i===0)ring.rotation.x=Math.PI/2;this.group.add(ring);this.rings.push(ring);
    }
    const geometry=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1)),directions=[],speeds=[],seeds=[];
    let seed=731;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let i=0;i<320;i++){
      const angle=random()*Math.PI*2,z=random()*1.4-.25,radius=Math.sqrt(Math.max(0,1-Math.min(1,z*z)));
      directions.push(Math.cos(angle)*radius,Math.sin(angle)*radius,z);speeds.push(350+random()*1800);seeds.push(random());
    }
    geometry.setAttribute('direction',new T.InstancedBufferAttribute(new Float32Array(directions),3));geometry.setAttribute('speed',new T.InstancedBufferAttribute(new Float32Array(speeds),1));geometry.setAttribute('seed',new T.InstancedBufferAttribute(new Float32Array(seeds),1));geometry.instanceCount=320;
    this.sparks=new T.Mesh(geometry,new T.ShaderMaterial({uniforms:{age:{value:0},color:{value:this.color}},transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,blending:T.AdditiveBlending,
      vertexShader:`attribute vec3 direction;attribute float speed;attribute float seed;uniform float age;varying vec2 vUv;varying float vFade;
        void main(){
          vUv=uv;float t=max(0.,age-seed*.075),life=.75+seed*.95;vFade=(1.-smoothstep(life*.3,life,t))*smoothstep(0.,.025,t);
          vec3 p=direction*speed*t/(1.+t*.6);p.z-=160.*t*t;
          vec4 center=modelViewMatrix*vec4(p,1.);vec2 axis=normalize((mat3(modelViewMatrix)*direction).xy+vec2(.001));
          float width=7.+seed*10.,length=40.+speed*.06*(1.-min(1.,t));
          center.xy+=axis*position.y*length+vec2(-axis.y,axis.x)*position.x*width;
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`uniform vec3 color;varying vec2 vUv;varying float vFade;
        void main(){vec2 p=abs(vUv-.5)*2.;float glow=pow(1.-p.x,2.)*(1.-smoothstep(.3,1.,p.y));
          gl_FragColor=vec4(mix(color*2.,vec3(2.5),pow(glow,4.)*.65),glow*vFade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));this.sparks.frustumCulled=false;this.group.add(this.sparks);
  }
  trigger(position,team=0){
    this.age=0;this.group.position.set(position[0],position[1],Math.max(100,position[2]));this.color.setHex(team===0?0x299bff:0xff791c);
    this.rings.forEach(ring=>ring.material.color.copy(this.color).multiplyScalar(2));this.group.visible=true;
  }
  clear(){this.age=Infinity;this.group.visible=false;}
  update(dt,effects){
    if(!this.group.visible)return;
    this.age+=dt;const t=this.age;if(t>1.9){this.group.visible=false;return;}
    this.flash.scale.setScalar(70+Math.min(1,t/.32)*650);this.flash.material.opacity=Math.max(0,1-t/.42)*.85;
    this.flash.material.color.copy(this.color).lerp(this.white,Math.max(0,1-t*5));
    this.flash.visible=effects&&t<.42;this.sparks.visible=effects;this.sparks.material.uniforms.age.value=t;
    this.rings.forEach((ring,i)=>{ring.scale.setScalar(80+t*(i?1200:1600));ring.material.opacity=Math.max(0,1-t/(i?1.2:.9))*.9;});
  }
}
