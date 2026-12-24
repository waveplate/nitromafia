import * as T from 'three';

// TeamUIX's web cellwall: https://teamuix.net/assets/cellwall.js
// Its pattern originates in xemu.app. Draw the tile locally instead of fetching
// the website's SVG or loading a second Three.js build/renderer at runtime.
const RADIUS=45;
const BASE_COLOR=0x2727f5;

function cellTexture(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#0f3205';ctx.fillRect(0,0,256,256);
  ctx.strokeStyle='#21610d';ctx.lineWidth=8;ctx.strokeRect(0,0,256,256);
  ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(256,256);
  for(const [junction,ends] of [
    [[.65,.35],[[.5,0],[1,.5],[.5,.5]]],
    [[.35,.65],[[0,.5],[.5,1],[.5,.5]]],
  ])for(const end of ends){ctx.moveTo(junction[0]*256,junction[1]*256);ctx.lineTo(end[0]*256,end[1]*256);}
  ctx.stroke();
  const texture=new T.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(50,-25);
  // Preserve the source effect's untagged texture colour values, which combine
  // with its blue material tint to produce the dark dashboard cellwall.
  texture.colorSpace=T.NoColorSpace;return texture;
}

export class MenuCellwall{
  constructor(scene,camera){
    this.texture=cellTexture();
    const geometry=new T.SphereGeometry(RADIUS,50,25);geometry.scale(-1,1,1);
    // Scaling flips the sphere winding; FrontSide then renders its interior.
    this.material=new T.MeshBasicMaterial({map:this.texture,color:BASE_COLOR,side:T.FrontSide,toneMapped:false,depthWrite:false});
    this.mesh=new T.Mesh(geometry,this.material);this.mesh.name='XboxCellwall';this.mesh.renderOrder=-100;
    this.mesh.position.set(camera.position.x-.12*RADIUS,camera.position.y,camera.position.z-.65*RADIUS);scene.add(this.mesh);
    scene.fog=new T.Fog(0x000000,.2*RADIUS,2.45*RADIUS);
  }
  update(dt,animate){
    if(animate)this.mesh.rotation.y+=dt*.012;
  }
}
