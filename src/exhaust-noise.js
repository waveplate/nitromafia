/*
 * Adapted from aeronautic's packages/afterburner/src/noise-volume.ts.
 * Copyright (c) 2026 Romain Le Gall. MIT; see /licenses/aeronautic.txt.
 * Uses one 32³ channel for the game's smaller, bounded exhaust volumes.
 */
import * as T from 'three';
let shared;
const fade=t=>t*t*t*(t*(t*6-15)+10);
const lerp=(a,b,t)=>a+(b-a)*t;
function randomGenerator(seed){
  let state=seed>>>0;
  return ()=>{state=(state+0x6d2b79f5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
}
export function getExhaustNoise(){
  if(shared)return shared;
  const size=32,period=8,random=randomGenerator(0x5eed1e55),gradients=new Float32Array(period*period*period*3);
  for(let i=0;i<gradients.length;i+=3){const z=random()*2-1,angle=random()*Math.PI*2,ring=Math.sqrt(1-z*z);gradients[i]=ring*Math.cos(angle);gradients[i+1]=ring*Math.sin(angle);gradients[i+2]=z;}
  const raw=new Float32Array(size*size*size);let sum=0,squares=0;
  function noise(x,y,z){
    const cx=Math.floor(x),cy=Math.floor(y),cz=Math.floor(z),fx=x-cx,fy=y-cy,fz=z-cz;
    const wrap=n=>((n%period)+period)%period;
    const corner=(i,j,k)=>{const index=((wrap(cx+i)*period+wrap(cy+j))*period+wrap(cz+k))*3;return gradients[index]*(fx-i)+gradients[index+1]*(fy-j)+gradients[index+2]*(fz-k);};
    const u=fade(fx),v=fade(fy),w=fade(fz);
    return lerp(lerp(lerp(corner(0,0,0),corner(1,0,0),u),lerp(corner(0,1,0),corner(1,1,0),u),v),lerp(lerp(corner(0,0,1),corner(1,0,1),u),lerp(corner(0,1,1),corner(1,1,1),u),v),w);
  }
  for(let z=0;z<size;z++)for(let y=0;y<size;y++)for(let x=0;x<size;x++){const value=noise((x+.5)*period/size,(y+.5)*period/size,(z+.5)*period/size),index=(z*size+y)*size+x;raw[index]=value;sum+=value;squares+=value*value;}
  const mean=sum/raw.length,deviation=Math.sqrt(Math.max(squares/raw.length-mean*mean,1e-12)),gain=.184/deviation,bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=Math.round(T.MathUtils.clamp((raw[i]-mean)*gain+.5,0,1)*255);
  shared=new T.Data3DTexture(bytes,size,size,size);shared.name='JetPlumeGradientNoise';shared.format=T.RedFormat;shared.type=T.UnsignedByteType;shared.magFilter=shared.minFilter=T.LinearFilter;shared.wrapS=shared.wrapT=shared.wrapR=T.RepeatWrapping;shared.generateMipmaps=false;shared.unpackAlignment=1;shared.needsUpdate=true;return shared;
}
