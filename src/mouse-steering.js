const clamp=value=>Math.max(-1,Math.min(1,value));

// Accumulate relative motion immediately. Only the return to neutral is eased;
// moving the mouse never waits for a smoothing filter or a screen-centre offset.
export class RelativeMouse{
  constructor(){this.reset();}
  reset(now=performance.now()){this.x=0;this.y=0;this.lastMotion=now;this.updated=now;}
  advance(now,config){
    const idleAfter=this.lastMotion+24;
    const idle=Math.max(0,now-Math.max(this.updated,idleAfter));this.updated=now;
    const step=idle/config.mouseReturnMs;
    const centre=value=>Math.sign(value)*Math.max(0,Math.abs(value)-step);
    this.x=centre(this.x);this.y=centre(this.y);
  }
  move(dx,dy,now,config){
    if(!Number.isFinite(dx)||!Number.isFinite(dy)||(!dx&&!dy))return false;
    this.advance(now,config);const gain=config.mouseSensitivity/100;
    this.x=clamp(this.x+dx*gain);this.y=clamp(this.y+dy*gain);this.lastMotion=now;return true;
  }
  value(axis,config){const magnitude=Math.abs(axis),deadzone=config.mouseDeadzone;return magnitude<=deadzone?0:Math.sign(axis)*Math.pow((magnitude-deadzone)/(1-deadzone),config.mouseResponse);}
}
