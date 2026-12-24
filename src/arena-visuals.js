import * as T from 'three';

export function makeFenceMaterial(){
  const material=new T.MeshStandardMaterial({color:0x719d89,roughness:.85,metalness:.05,side:T.DoubleSide,transparent:true,depthWrite:false});
  material.userData.detail={value:true};
  material.onBeforeCompile=shader=>{
    shader.uniforms.fenceDetail=material.userData.detail;
    shader.vertexShader='varying vec3 vFencePosition;\nvarying vec3 vFenceNormal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFencePosition = (modelMatrix * vec4(position, 1.0)).xyz;\nvFenceNormal = mat3(modelMatrix) * normal;');
    shader.fragmentShader='varying vec3 vFencePosition;\nvarying vec3 vFenceNormal;\nuniform bool fenceDetail;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      if (!fenceDetail && vFencePosition.z > 200.0) discard;
      vec3 fenceAxis = abs(normalize(vFenceNormal));
      vec2 fenceUV = fenceAxis.z > 0.65 ? vFencePosition.xy : (fenceAxis.x > fenceAxis.y ? vFencePosition.yz : vFencePosition.xz);
      vec2 fenceGrid = vec2(fenceUV.x + fenceUV.y, fenceUV.x - fenceUV.y) / 180.0;
      vec2 fenceCell = abs(fract(fenceGrid) - 0.5);
      float fenceDistance = min(fenceCell.x, fenceCell.y);
      float fenceAA = clamp(fwidth(fenceDistance), 0.003, 0.08);
      float fenceWire = 1.0 - smoothstep(0.009, 0.009 + fenceAA, fenceDistance);
      fenceWire = mix(fenceWire, 0.03, smoothstep(0.15, 0.6, max(fwidth(fenceGrid.x), fwidth(fenceGrid.y))));
      diffuseColor.a *= mix(1.0, fenceWire * 0.48, smoothstep(120.0, 200.0, vFencePosition.z));
      diffuseColor.a *= 1.0 - smoothstep(1700.0, 2030.0, vFencePosition.z);
      if (diffuseColor.a < 0.025) discard;
    `);
  };
  material.customProgramCacheKey=()=> 'outdoor-diamond-fence-v3';
  return material;
}

export function buildOutdoorArena(scene,collision,fence,turfTexture){
  const mat=color=>new T.MeshStandardMaterial({color,roughness:.78,metalness:.05});
  const flat=color=>new T.MeshBasicMaterial({color});
  const boxes=new Map();
  const box=(x,y,z,w,d,h,material)=>{if(!boxes.has(material))boxes.set(material,[]);boxes.get(material).push([x,y,z,w,d,h]);};
  const line=(points,color,opacity=1)=>{const mesh=new T.Line(new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p))),new T.LineBasicMaterial({color,transparent:true,opacity}));scene.add(mesh);return mesh;};
  const turf=new T.Mesh(new T.PlaneGeometry(8192,12000),new T.MeshStandardMaterial({color:0xffffff,map:turfTexture,roughness:1}));turf.position.z=-.3;scene.add(turf);
  const white=0xe2eee0;
  line([[-3780,0,2],[3780,0,2]],white,.85);
  for(const radius of [920,100]){const mesh=new T.Mesh(new T.RingGeometry(radius-7,radius+7,96),new T.MeshBasicMaterial({color:white,side:T.DoubleSide}));mesh.position.z=2;scene.add(mesh);}
  const post=mat(0xe2e9df);
  for(const sign of [-1,1]){
    const color=sign<0?0x319fff:0xffa24e;
    line([[-1500,sign*5100,2],[-1500,sign*3850,2],[1500,sign*3850,2],[1500,sign*5100,2]],white,.8);
    const path=new T.CurvePath(),point=(x,z)=>new T.Vector3(x,sign*5105,z);
    path.add(new T.LineCurve3(point(-893,20),point(-893,520)));
    path.add(new T.QuadraticBezierCurve3(point(-893,520),point(-893,644),point(-769,644)));
    path.add(new T.LineCurve3(point(-769,644),point(769,644)));
    path.add(new T.QuadraticBezierCurve3(point(769,644),point(893,644),point(893,520)));
    path.add(new T.LineCurve3(point(893,520),point(893,20)));
    const goalFrame=new T.Mesh(new T.TubeGeometry(path,64,19,10,false),mat(0x4e5e6e));goalFrame.name=`GoalFrame-${sign}`;scene.add(goalFrame);
    const goalLight=new T.Mesh(new T.TubeGeometry(path,64,11,8,false),flat(color));goalLight.position.y=-sign*14;goalLight.name=`GoalLight-${sign}`;scene.add(goalLight);
    // Keep fence supports outside the entire goal opening.
    for(const x of [-2800,-1400,1400,2800])box(x,sign*5180,1040,24,24,2080,post);
    box(0,sign*5180,2055,5800,22,22,post);
    const wall=new T.Mesh(new T.PlaneGeometry(7680,2048),fence);wall.rotation.set(Math.PI/2,Math.PI/2,0);wall.position.set(sign*4096,0,1024);scene.add(wall);collision.push(wall);
    for(let y=-3600;y<=3600;y+=1200)box(sign*4130,y,1040,24,24,2080,post);
    box(sign*4130,0,2055,22,7550,22,post);
    line([[sign*4090,-3800,135],[sign*4090,3800,135]],color,.7);
    // A low advertising rail keeps the entire skyline visible.
    box(0,sign*6400,135,5600,45,160,mat(0xe1eadd));
    const banner=document.createElement('canvas');banner.width=1024;banner.height=128;
    const ctx=banner.getContext('2d');ctx.fillStyle='#e1eadd';ctx.fillRect(0,0,1024,128);ctx.font='700 58px Arial';ctx.textAlign='center';ctx.fillStyle='#3e6b5a';ctx.fillText('N I T R O M A F I A',512,86);
    const tex=new T.CanvasTexture(banner);tex.colorSpace=T.SRGBColorSpace;
    const ad=new T.Mesh(new T.PlaneGeometry(1800,160),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));ad.rotation.x=Math.PI/2;ad.position.set(0,sign*6370,135);if(sign<0)ad.rotation.y=Math.PI;scene.add(ad);
  }
  // A transparent ceiling keeps the regulation collision height while opening the sky.
  const ceiling=new T.Mesh(new T.PlaneGeometry(8192,10240),new T.MeshBasicMaterial({side:T.DoubleSide}));ceiling.position.z=2048;ceiling.visible=false;scene.add(ceiling);collision.push(ceiling);
  const boxGeometry=new T.BoxGeometry(1,1,1),matrix=new T.Matrix4();
  for(const [material,instances] of boxes){
    const mesh=new T.InstancedMesh(boxGeometry,material,instances.length);
    instances.forEach(([x,y,z,w,d,h],index)=>{matrix.makeScale(w,d,h);matrix.setPosition(x,y,z);mesh.setMatrixAt(index,matrix);});
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();scene.add(mesh);
  }
}
