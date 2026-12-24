import * as T from 'three';

function energyMaterial(column=false){
  return new T.ShaderMaterial({uniforms:{time:{value:0}},transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,blending:T.AdditiveBlending,
    vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 vUv;uniform float time;
      void main(){
        float alpha;
        ${column?`
          float rise=fract(vUv.y-time*.23);float ribbons=pow(max(0.,sin(vUv.x*31.4159-vUv.y*9.+time*3.)),9.);
          float particles=pow(max(0.,sin(vUv.x*94.248+vUv.y*34.-time*5.)),18.);
          alpha=pow(1.-vUv.y,1.4)*sin(vUv.y*3.14159)*(.07+ribbons*.48+particles*.32)*(0.7+rise*.3);
        `:`
          float radius=length((vUv-.5)*2.);if(radius>1.)discard;
          float halo=exp(-radius*4.5)*(1.-smoothstep(.65,1.,radius));
          float ring=1.-smoothstep(.012,.045,abs(radius-.60));
          float ripple=pow(max(0.,sin(radius*30.-time*3.)),12.)*(1.-radius)*.10;
          alpha=halo*.75+ring*.3+ripple;
        `}
        gl_FragColor=vec4(vec3(2.2,1.1,.18),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class BoostPads{
  constructor(scene,state){
    this.pads=[];this.batches=[];this.matrix=new T.Matrix4();this.position=new T.Vector3();this.rotation=new T.Quaternion();this.scale=new T.Vector3(1,1,1);this.axis=new T.Vector3(0,0,1);this.tilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2);
    this.glow=new T.InstancedMesh(new T.PlaneGeometry(1,1),energyMaterial(),state[40]);this.glow.frustumCulled=false;scene.add(this.glow);
    this.columns=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,12,1,true),energyMaterial(true),6);this.columns.frustumCulled=false;scene.add(this.columns);let columnSlot=0;
    for(const big of [false,true]){
      const indices=Array.from({length:state[40]},(_,i)=>i).filter(i=>!!state[48+i*6+4]===big);
      const ring=new T.InstancedMesh(new T.RingGeometry(big?125.5:67,big?134.5:73,48),new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide,transparent:true,opacity:.8}),indices.length);
      const core=new T.InstancedMesh(big?new T.IcosahedronGeometry(37,1):new T.CylinderGeometry(22,28,8,6),new T.MeshStandardMaterial({color:0xffd786,emissive:0xffa51e,emissiveIntensity:1.6,metalness:.2,roughness:.3}),indices.length);
      ring.instanceMatrix.setUsage(T.StaticDrawUsage);core.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(ring,core);
      const batch={ring,core,big};this.batches.push(batch);
      indices.forEach((index,slot)=>{
        const offset=48+index*6,x=state[offset],y=state[offset+1];
        this.matrix.makeTranslation(x,y,4);ring.setMatrixAt(slot,this.matrix);ring.setColorAt(slot,new T.Color(0xd0ab68));
        this.pads.push({index,slot,batch,x,y,active:null,column:big?columnSlot++:null});
      });
      ring.instanceMatrix.needsUpdate=true;ring.computeBoundingSphere();
      // Core matrices can change from a zero scale as pads respawn; don't cull from stale bounds.
      core.frustumCulled=false;
    }
    this.update(state,0,false);
  }
  update(state,time,animate){
    this.glow.visible=this.columns.visible=animate;this.glow.material.uniforms.time.value=this.columns.material.uniforms.time.value=animate?time:0;
    for(const pad of this.pads){
      const active=!!state[48+pad.index*6+3],changed=active!==pad.active;
      if(!changed&&!(animate&&pad.batch.big&&active))continue;
      if(changed){
        pad.active=active;pad.batch.ring.setColorAt(pad.slot,new T.Color(active?0xffcc64:0x302b22));pad.batch.ring.instanceColor.needsUpdate=true;
        const size=pad.batch.big?460:190;this.matrix.makeScale(active?size:0,active?size:0,1);this.matrix.setPosition(pad.x,pad.y,3);this.glow.setMatrixAt(pad.index,this.matrix);this.glow.instanceMatrix.needsUpdate=true;
        if(pad.column!==null){this.position.set(pad.x,pad.y,95);this.scale.set(active?54:0,active?180:0,active?54:0);this.matrix.compose(this.position,this.tilt,this.scale);this.columns.setMatrixAt(pad.column,this.matrix);this.columns.instanceMatrix.needsUpdate=true;}
      }
      this.position.set(pad.x,pad.y,pad.batch.big?66+(animate?Math.sin(time*2+pad.index)*7:0):10);this.scale.setScalar(active?1:0);
      this.rotation.setFromAxisAngle(this.axis,animate&&pad.batch.big?time*1.6:0).multiply(this.tilt);
      this.matrix.compose(this.position,this.rotation,this.scale);pad.batch.core.setMatrixAt(pad.slot,this.matrix);pad.batch.core.instanceMatrix.needsUpdate=true;
    }
  }
}
