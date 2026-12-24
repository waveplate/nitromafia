let selectedIndex=null;
export function getGamepad(){
  const pads=Array.from(navigator.getGamepads?.()||[]).filter(pad=>pad&&pad.connected!==false);
  const active=pads.find(pad=>pad.buttons.some(button=>button.pressed||button.value>.5)||pad.axes.some(axis=>Math.abs(axis)>.3));
  const pad=active||pads.find(pad=>pad.index===selectedIndex)||pads[0];
  if(pad)selectedIndex=pad.index;
  return pad||null;
}
export function buttonDown(pad,index){const button=pad?.buttons[index];return !!button&&(button.pressed||button.value>.5);}

export class DirectionRepeat{
  constructor(delay=330,interval=140){this.delay=delay;this.interval=interval;this.reset();}
  reset(){this.direction=0;this.nextAt=0;}
  read(direction,now=performance.now()){
    if(!direction){this.reset();return 0;}
    if(direction!==this.direction){this.direction=direction;this.nextAt=now+this.delay;return direction;}
    if(now>=this.nextAt){this.nextAt=now+this.interval;return direction;}
    return 0;
  }
}
