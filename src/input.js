import { getGamepad } from './gamepad.js';
import { RelativeMouse } from './mouse-steering.js';

export const ACTIONS = [
  ['forward', 'Accelerate'], ['reverse', 'Brake / reverse'],
  ['left', 'Steer / yaw left'], ['right', 'Steer / yaw right'],
  ['pitchForward', 'Pitch nose down'], ['pitchBack', 'Pitch nose up'],
  ['jump', 'Jump / flip'], ['boost', 'Boost'], ['slide', 'Powerslide / air roll'],
  ['rollLeft', 'Air roll left'], ['rollRight', 'Air roll right'],
  ['camera', 'Toggle ball camera'], ['rear', 'Look behind'], ['reset', 'Reset arena'],
  ['front', 'Ball in front'], ['pop', 'Pop ball up'], ['pass', 'Pass to me'],
  ['recover', 'Recover car'], ['pause', 'Pause / resume'], ['help', 'Show controls'], ['music', 'Toggle music'],
  ['radio','Open music player'],['chat','Open quick chat'],['textChat','Text chat: everyone'],['teamTextChat','Text chat: team'],
  ['players','Players and connection'],['skipReplay','Skip goal replay'],
  ['lookLeft','Camera swivel left'], ['lookRight','Camera swivel right'],
  ['lookUp','Camera swivel up'], ['lookDown','Camera swivel down'],
  ['chatCompliments','Quick chat: compliments'],['chatApologies','Quick chat: apologies'],['chatTeam','Quick chat: team play'],['chatReactions','Quick chat: reactions'],
];
const DEFAULT_KEYS = {
  forward: ['KeyW', 'ArrowUp'], reverse: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  pitchForward: ['KeyW', 'ArrowUp'], pitchBack: ['KeyS', 'ArrowDown'],
  jump: ['Space', 'Mouse2'], boost: ['Mouse0', 'KeyB'],
  slide: ['ShiftLeft', 'ShiftRight'], rollLeft: ['KeyQ'], rollRight: ['KeyE'],
  camera: ['KeyC'], rear: ['KeyV'], reset: ['KeyR'],
  front: ['Digit1'], pop: ['Digit2'], pass: ['Digit3'], recover: ['Digit4', 'Backspace'],
  pause: ['Escape'], help: ['KeyH'], music: ['Backquote'],
  radio:['KeyM'],chat:['KeyT'],textChat:['Enter'],teamTextChat:['KeyY'],
  players:['Tab'],skipReplay:['Space'],
  lookLeft:[],lookRight:[],lookUp:[],lookDown:[],
  chatCompliments:['Digit1'],chatApologies:['Digit2'],chatTeam:['Digit3'],chatReactions:['Digit4'],
};
const DEFAULT_PAD = {
  forward: 'Button7', reverse: 'Button6', left: 'Axis0-', right: 'Axis0+',
  pitchForward: 'Axis1-', pitchBack: 'Axis1+', jump: 'Button0', boost: 'Button1',
  slide: 'Button2', rollLeft: null, rollRight: null, camera: 'Button3', rear: 'Button11',
  reset: 'Button5', front: 'Button13', pop: 'Button12', pass: 'Button14',
  recover: 'Button15', pause: 'Button9', help: null, music: null, airRollModifier: 'Button2',
  radio:null,chat:null,textChat:null,teamTextChat:null,
  players:'Button4',skipReplay:'Button0',
  lookLeft:'Axis2-',lookRight:'Axis2+',lookUp:'Axis3-',lookDown:'Axis3+',
  chatCompliments:'Button14',chatApologies:'Button13',chatTeam:'Button12',chatReactions:'Button15',
};
const PREVIOUS_PAD_DEFAULTS = {
  rear:'Button10',reset:'Button8',airRollModifier:'Button4',radio:'Button11',players:'Button8',
  chatCompliments:'Button12',chatApologies:'Button13',chatTeam:'Button14',chatReactions:'Button15',
};

export function migratePadControls(config, saved) {
  if (saved.padControlsVersion === 2) return;
  for (const [action, oldBinding] of Object.entries(PREVIOUS_PAD_DEFAULTS)) {
    if (saved.pad?.[action] === oldBinding) config.pad[action] = DEFAULT_PAD[action];
  }
  config.padControlsVersion = 2;
}
const ACTION_COMMANDS = {camera:'camera', reset:'reset', pause:'pause', help:'help', front:'1', pop:'2', pass:'3', recover:'4', music:'music',radio:'radio',chat:'chat',textChat:'text-chat',teamTextChat:'team-text-chat',players:'players',skipReplay:'skip-replay',chatCompliments:'chat1',chatApologies:'chat2',chatTeam:'chat3',chatReactions:'chat4'};
const STORAGE = 'nitromafia-controls-v1';
export function defaultControls(mode='keyboard') {
  const keys={},mouseButtons={};for(const [action,bindings] of Object.entries(DEFAULT_KEYS)){keys[action]=bindings.filter(code=>!code.startsWith('Mouse'));mouseButtons[action]=bindings.filter(code=>code.startsWith('Mouse'));}
  return {mode, padControlsVersion:2, mouseControlsVersion:2, mouseSensitivity:1.25, mouseDeadzone:0,mouseResponse:.75,mouseReturnMs:90,invertMousePitch:false, padDeadzone:.12,
    keys,mouseButtons,pad:{...DEFAULT_PAD}};
}
export function keyLabel(code) {
  if(!code) return '—';
  const names={Backquote:'`',Space:'Space',ShiftLeft:'L Shift',ShiftRight:'R Shift',ControlLeft:'L Ctrl',ControlRight:'R Ctrl',AltLeft:'L Alt',AltRight:'R Alt',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Mouse0:'LMB',Mouse1:'MMB',Mouse2:'RMB',Mouse3:'Mouse 4',Mouse4:'Mouse 5',Backspace:'Backspace',Escape:'Esc'};
  return names[code] || code.replace(/^Key|^Digit/,'');
}
export function padLabel(code) {
  if(!code) return '—';
  const buttons=['A / ✕','B / ◯','X / □','Y / △','LB / L1','RB / R1','LT / L2','RT / R2','View / Share','Menu / Options','L Stick','R Stick','D-pad ↑','D-pad ↓','D-pad ←','D-pad →','Home'];
  if(code.startsWith('Button')) return buttons[Number(code.slice(6))] || `Button ${code.slice(6)}`;
  const match=code.match(/^Axis(\d+)([+-])$/);
  if(match) {
    const axis=Number(match[1]),sign=match[2];
    if(axis<4) return `${axis<2?'L':'R'} Stick ${axis%2?(sign==='+'?'↓':'↑'):(sign==='+'?'→':'←')}`;
    return `Axis ${axis} ${sign}`;
  }
  return code;
}
export function padValue(pad,binding,deadzone=.12) {
  if(!pad||!binding) return 0;
  if(binding.startsWith('Button')) return pad.buttons[Number(binding.slice(6))]?.value || 0;
  const match=binding.match(/^Axis(\d+)([+-])$/); if(!match) return 0;
  const value=(pad.axes[Number(match[1])] || 0)*(match[2]==='+'?1:-1);
  return value<=deadzone?0:Math.min(1,(value-deadzone)/(1-deadzone));
}

export class Input {
  constructor(onAction) {
    this.keys=new Set(); this.mouse=new Set(); this.touch={}; this.axes={x:0,y:0};
    this.mouseAim={x:0,y:0,visible:false,clientX:0,clientY:0};
    this.relativeMouse=new RelativeMouse();
    this.onAction=onAction; this.enabled=false; this.capture=false; this.previousPad={}; this.lastDevice='mouse';
    this.background=document.hidden||!document.hasFocus();
    this.config=defaultControls();
    try {
      const saved=JSON.parse(localStorage.getItem(STORAGE)||'null');
      if(saved){
        this.config={...this.config,...saved,mode:saved.modeExplicit?saved.mode:'keyboard',keys:{...this.config.keys,...saved.keys},mouseButtons:{...this.config.mouseButtons,...saved.mouseButtons},pad:{...this.config.pad,...saved.pad}};
        migratePadControls(this.config, saved);
        if(!saved.mouseButtons)for(const [action,bindings] of Object.entries(saved.keys||{}))if(Array.isArray(bindings))this.config.mouseButtons[action]=bindings.filter(code=>code.startsWith('Mouse'));
        if(saved.mouseControlsVersion!==2)Object.assign(this.config,{mouseControlsVersion:2,mouseDeadzone:0,mouseResponse:.75,mouseReturnMs:90});
      }
    } catch {}
    this.validateConfig();
    window.addEventListener('keydown',e=>{
      if(this.capture||(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)&&!this.config.keys.pause.includes(e.code))) return;
      if(this.menuActive){if(!e.repeat)for(const name of ['music','radio'])if(this.config.keys[name].includes(e.code)){e.preventDefault();onAction(name);}return;}
      if(e.code==='Escape'&&performance.now()-(this.pointerUnlockedAt??-Infinity)<100)return;
      if(Object.values(this.config.keys).some(bindings=>bindings.includes(e.code))) e.preventDefault();
      this.keys.add(e.code);
      if(!e.repeat) for(const [action,command] of Object.entries(ACTION_COMMANDS)) if(this.commandEnabled(action)&&this.config.keys[action].includes(e.code)) onAction(command);
      if(this.enabled&&this.config.mode==='mouse'&&e.code!=='Escape'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)this.requestMouseLock();
    });
    window.addEventListener('keyup',e=>{
      this.keys.delete(e.code);
      if(this.matchActive&&this.config.keys.players.includes(e.code))this.onAction('players-close');
    });
    const canvas=document.querySelector('#arena');
    this.canvas=canvas;
    canvas.addEventListener('pointerdown',e=>{
      if(!this.enabled||this.capture||e.pointerType!=='mouse') return;
      this.mouse.add(e.button); e.preventDefault();
      if(this.config.mode==='mouse')this.requestMouseLock();
      const token=`Mouse${e.button}`;
      for(const [action,command] of Object.entries(ACTION_COMMANDS)) if(this.commandEnabled(action)&&this.config.mouseButtons[action].includes(token)) onAction(command);
    });
    window.addEventListener('pointerup',e=>this.mouse.delete(e.button));
    window.addEventListener('mousemove',e=>{
      if(!this.enabled||this.capture||this.config.mode!=='mouse'||(document.pointerLockElement!==canvas&&e.target!==canvas)){this.mouseAim.visible=false;return;}
      if(this.lastDevice==='gamepad')this.relativeMouse.reset();
      if(this.relativeMouse.move(e.movementX,e.movementY,performance.now(),this.config)){this.lastDevice='mouse';this.mouseAim.visible=true;}
    });
    document.addEventListener('pointerlockchange',()=>{
      const locked=document.pointerLockElement===canvas;this.clearMouse();
      if(locked){if(!this.enabled||this.capture||this.config.mode!=='mouse')this.releaseMouseLock();return;}
      this.pointerUnlockedAt=performance.now();
      if(this.releasingPointer){this.releasingPointer=false;return;}
      // Escape can release pointer lock before its key event. A focus loss must not open Pause.
      setTimeout(()=>{if(this.enabled&&this.config.mode==='mouse'&&!this.background&&document.hasFocus()&&!document.hidden)this.onAction('pause');},0);
    });
    canvas.addEventListener('contextmenu',e=>e.preventDefault());
    canvas.addEventListener('auxclick',e=>e.preventDefault());
    window.addEventListener('blur',()=>{this.background=true;this.padBlockedUntilNeutral=true;this.clear();});
    window.addEventListener('focus',()=>{this.background=false;this.clear();});
    document.addEventListener('visibilitychange',()=>{this.background=document.hidden||!document.hasFocus();if(this.background){this.padBlockedUntilNeutral=true;this.clear();}});
    for(const button of document.querySelectorAll('[data-hold]')) {
      button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);this.touch[button.dataset.hold]=true;button.classList.add('held');});
      for(const event of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(event,()=>{this.touch[button.dataset.hold]=false;button.classList.remove('held');});
    }
    const joy=document.querySelector('#joystick'),stick=document.querySelector('#stick');let pointer=null;
    const move=e=>{if(e.pointerId!==pointer)return;const r=joy.getBoundingClientRect();let x=(e.clientX-r.left-r.width/2)/40,y=(e.clientY-r.top-r.height/2)/40;const len=Math.max(1,Math.hypot(x,y));x/=len;y/=len;this.axes={x,y:-y};stick.style.transform=`translate(${x*34}px,${y*34}px)`;};
    joy.addEventListener('pointerdown',e=>{pointer=e.pointerId;joy.setPointerCapture(pointer);move(e);});joy.addEventListener('pointermove',move);
    for(const event of ['pointerup','pointercancel','lostpointercapture']) joy.addEventListener(event,()=>{pointer=null;this.axes={x:0,y:0};stick.style.transform='';});
    if(matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch-mode');
  }
  validateConfig() {
    const c=this.config;
    c.mode=['mouse','gamepad'].includes(c.mode)?c.mode:'keyboard';
    c.mouseSensitivity=Math.max(.1,Math.min(30,Number(c.mouseSensitivity)||1.25));
    c.mouseDeadzone=Math.max(0,Math.min(.35,Number(c.mouseDeadzone)||0));
    c.mouseResponse=Math.max(.5,Math.min(1.8,Number(c.mouseResponse)||.75));c.mouseReturnMs=Math.max(40,Math.min(240,Number(c.mouseReturnMs)||90));
    c.mouseControlsVersion=2;c.mouseButtons||={};
    c.padDeadzone=Math.max(.03,Math.min(.4,Number(c.padDeadzone)||.12));
    for(const [action] of ACTIONS) {
      if(!Array.isArray(c.keys[action])) c.keys[action]=structuredClone(DEFAULT_KEYS[action]);
      c.keys[action]=c.keys[action].filter(code=>typeof code==='string'&&!code.startsWith('Mouse')).slice(0,2);
      if(!Array.isArray(c.mouseButtons[action]))c.mouseButtons[action]=DEFAULT_KEYS[action].filter(code=>code.startsWith('Mouse'));
      c.mouseButtons[action]=c.mouseButtons[action].filter(code=>typeof code==='string'&&(code===''||/^Mouse\d+$/.test(code))).slice(0,2);
    }
  }
  save(){this.validateConfig();try{localStorage.setItem(STORAGE,JSON.stringify(this.config));}catch{}this.clear();if(this.config.mode!=='mouse')this.releaseMouseLock();}
  clearMouse(){this.relativeMouse.reset();this.mouseAim.visible=false;this.mouseAim.x=0;this.mouseAim.y=0;}
  clear(){this.keys.clear();this.mouse.clear();this.touch={};this.axes={x:0,y:0};this.clearMouse();}
  releaseMouseLock(){if(document.pointerLockElement===this.canvas){this.releasingPointer=true;document.exitPointerLock();}}
  async requestMouseLock(){
    if(!this.enabled||this.background||this.capture||this.menuActive||this.mouseOverlay||this.config.mode!=='mouse'||document.pointerLockElement||this.lockPending||!this.canvas.requestPointerLock)return;
    this.lockPending=true;
    try{await this.canvas.requestPointerLock({unadjustedMovement:true});}
    catch(error){if(this.enabled&&this.config.mode==='mouse'&&['NotSupportedError','TypeError'].includes(error.name))try{await this.canvas.requestPointerLock();}catch{}}
    finally{this.lockPending=false;}
  }
  keyValue(action){if(this.config.mode==='gamepad')return 0;return this.config.keys[action].some(code=>this.keys.has(code))||this.config.mouseButtons[action].some(code=>code&&this.mouse.has(Number(code.slice(5))))?1:0;}
  commandEnabled(action){if(['players','skipReplay','textChat','teamTextChat','chatCompliments','chatApologies','chatTeam','chatReactions'].includes(action))return !!this.matchActive;if(['front','pop','pass','recover'].includes(action))return !this.matchActive;return true;}
  read(){
    const neutral={throttle:0,steer:0,pitch:0,yaw:0,roll:0,jump:0,boost:0,slide:0,rear:false,lookX:0,lookY:0,mouseSteer:0,mousePitch:0};
    if(this.capture||this.menuActive||this.background) return neutral;
    const c=this.config,k=action=>this.keyValue(action);
    const pad=getGamepad();
    if(this.padBlockedUntilNeutral){
      if(!pad||(pad.buttons.every(b=>b.value<.4)&&pad.axes.every(a=>Math.abs(a)<.4)))this.padBlockedUntilNeutral=false;
      else return neutral;
    }
    const p=action=>padValue(pad,c.pad[action],c.padDeadzone);
    if(pad) {
      if(ACTIONS.some(([a])=>p(a)>.15)) this.lastDevice='gamepad';
      for(const [action,command] of Object.entries(ACTION_COMMANDS)) {
        const pressed=p(action)>.5;
        if(pressed&&!this.previousPad[action]&&this.commandEnabled(action)&&!this.skipPadCommands) this.onAction(command);
        if(action==='players'&&!pressed&&this.previousPad[action])this.onAction('players-close');
        this.previousPad[action]=pressed;
      }
    } else this.previousPad={};
    this.skipPadCommands=false;
    const mouseActive=c.mode==='mouse'&&this.mouseAim.visible&&this.lastDevice!=='gamepad'&&this.enabled;
    this.relativeMouse.advance(performance.now(),c);this.mouseAim.x=this.relativeMouse.x;this.mouseAim.y=this.relativeMouse.y;
    const mx=mouseActive?this.relativeMouse.value(this.relativeMouse.x,c):0;
    const my=mouseActive?this.relativeMouse.value(this.relativeMouse.y,c)*(c.invertMousePitch?1:-1):0;
    const keyboardX=k('right')-k('left'),padX=p('right')-p('left');
    const keyboardSlide=k('slide')||this.touch.slide,freeRoll=p('airRollModifier')>.5;
    // RocketSim's positive local Y points left; invert horizontal user inputs.
    const steer=-(keyboardX+padX+this.axes.x+mx);
    const yaw=-((keyboardSlide?0:keyboardX+this.axes.x+mx)+(freeRoll?0:padX));
    const roll=k('rollLeft')-k('rollRight')+p('rollLeft')-p('rollRight')-(keyboardSlide?keyboardX+this.axes.x+mx:0)-(freeRoll?padX:0);
    const pitch=my+k('pitchBack')-k('pitchForward')+p('pitchBack')-p('pitchForward')-this.axes.y;
    const clamp=v=>Math.max(-1,Math.min(1,v));
    return {throttle:clamp(k('forward')-k('reverse')+p('forward')-p('reverse')+this.axes.y),steer:clamp(steer),pitch:clamp(pitch),yaw:clamp(yaw),roll:clamp(roll),
      jump:+!!(k('jump')||p('jump')>.5||this.touch.jump),boost:+!!(k('boost')||p('boost')>.5||this.touch.boost),
      slide:+!!(keyboardSlide||p('slide')>.5||freeRoll),rear:!!(k('rear')||p('rear')>.5),
      lookX:clamp(k('lookRight')-k('lookLeft')+p('lookRight')-p('lookLeft')),
      lookY:clamp(k('lookUp')-k('lookDown')+p('lookUp')-p('lookDown')),
      mouseSteer:mx,mousePitch:my};
  }
}
