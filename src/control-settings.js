import { ACTIONS, defaultControls, keyLabel, padLabel } from './input.js';
import { getGamepad } from './gamepad.js';

const $=selector=>document.querySelector(selector);
const create=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
export class ControlSettings {
  constructor(input,onChange){
    this.input=input;this.onChange=onChange;this.isOpen=false;this.capturing=null;
    $('#control-mode').addEventListener('change',e=>{input.config.mode=e.target.value;input.config.modeExplicit=true;this.save();this.render();});
    for(const [id,property] of [['mouse-sensitivity','mouseSensitivity'],['mouse-sensitivity-number','mouseSensitivity'],['mouse-response','mouseResponse'],['mouse-return','mouseReturnMs'],['mouse-deadzone','mouseDeadzone'],['pad-deadzone','padDeadzone']]){
      $(`#${id}`).addEventListener('input',e=>{input.config[property]=Number(e.target.value);this.save();this.renderOptions();});
    }
    $('#invert-mouse-pitch').addEventListener('change',e=>{input.config.invertMousePitch=e.target.checked;this.save();});
    $('#binding-cancel').addEventListener('click',()=>this.cancelCapture());
    $('#bindings-defaults').addEventListener('click',()=>{
      this.cancelCapture();const c=input.config,d=defaultControls(c.mode),device=this.device;
      if(device==='pad'){c.pad=d.pad;c.padDeadzone=d.padDeadzone;}
      else if(device==='mouse'){c.mouseButtons=d.mouseButtons;for(const key of ['mouseSensitivity','mouseDeadzone','mouseResponse','mouseReturnMs','invertMousePitch'])c[key]=d[key];}
      else c.keys=d.keys;
      this.save();this.render();$('#binding-status').textContent='Defaults restored for the selected device.';
    });
    document.addEventListener('keydown',e=>{
      if(!this.capturing)return;e.preventDefault();e.stopImmediatePropagation();
      if(e.code==='Escape'){this.cancelCapture();return;}
      if(e.code==='Delete'){this.finishCapture(null);return;}
      if(this.capturing.device==='keys'&&!e.repeat)this.finishCapture(e.code);
    },true);
    document.addEventListener('pointerdown',e=>{
      if(!this.capturing||e.target.closest('[data-capture-ignore]'))return;
      e.preventDefault();e.stopImmediatePropagation();
      if(this.capturing.device==='mouse'&&e.pointerType==='mouse')this.finishCapture(`Mouse${e.button}`);
    },true);
    document.addEventListener('contextmenu',e=>{if(this.isOpen)e.preventDefault();});
    this.render();this.onChange();
    setInterval(()=>{if(this.isOpen){const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);$('#controller-status').textContent=pad?`Connected: ${pad.id||'Standard controller'}`:'Connect a controller and press a button to activate it.';}},500);
  }
  setActive(active){if(this.isOpen===active)return;if(!active)this.cancelCapture();this.isOpen=active;if(active){this.input.clear();this.render();}}
  open(){this.onOpen?.();this.setActive(true);$('#control-mode').focus();}
  close(){this.setActive(false);this.onClose?.();}
  save(){this.input.save();this.onChange();}
  renderOptions(){
    const c=this.input.config;$('#control-mode').value=c.mode;
    this.device=c.mode==='gamepad'?'pad':c.mode==='mouse'?'mouse':'keys';
    $('#mode-description').textContent=c.mode==='mouse'?'Relative mouse movement steers and pitches. Stop moving to straighten. Click the arena to capture the mouse; Esc releases it. Keyboard pitch and throttle still work; edit their bindings under Keyboard.':c.mode==='gamepad'?'Configure controller buttons and sticks. Keyboard Esc still opens the menu. Controllers can also take over in either of the other modes.':'Configure keyboard steering, pitch and shortcuts. Mouse button bindings are edited under Mouse Pilot and also work with this mode.';
    $('#mouse-options').hidden=c.mode!=='mouse';
    $('.pad-deadzone-option').hidden=c.mode!=='gamepad';$('#controller-status').hidden=c.mode!=='gamepad';
    for(const [id,property] of [['mouse-sensitivity','mouseSensitivity'],['mouse-sensitivity-number','mouseSensitivity'],['mouse-response','mouseResponse'],['mouse-return','mouseReturnMs'],['mouse-deadzone','mouseDeadzone'],['pad-deadzone','padDeadzone']])$(`#${id}`).value=c[property];
    $('#response-value').value=`${c.mouseResponse.toFixed(2)}`;$('#return-value').value=`${c.mouseReturnMs} ms`;
    $('#deadzone-value').value=`${Math.round(c.mouseDeadzone*100)}%`;
    $('#pad-deadzone-value').value=`${Math.round(c.padDeadzone*100)}%`;
    $('#invert-mouse-pitch').checked=c.invertMousePitch;
    $('#binding-device-label').textContent=this.device==='pad'?'CONTROLLER':this.device==='mouse'?'MOUSE BUTTONS':'KEYBOARD';
  }
  render(){
    this.renderOptions();const list=$('#binding-list'),scroll=list.scrollTop;list.replaceChildren();
    const device=this.device,actions=device==='pad'?[...ACTIONS,['airRollModifier','Air roll modifier']]:ACTIONS;
    for(const [action,label] of actions){
      const row=create('div','binding-row'),name=create('span','binding-name',label);
      row.append(name);const keys=create('div','key-slots');
      if(device!=='pad')for(let slot=0;slot<2;slot++){
        const bindings=device==='mouse'?this.input.config.mouseButtons:this.input.config.keys;
        const button=create('button','bind-key',keyLabel(bindings[action][slot]));
        button.dataset.bindAction=action;button.dataset.bindSlot=slot;button.dataset.bindDevice=device;button.setAttribute('aria-label',`${label}, ${device==='mouse'?'mouse button':'keyboard'} slot ${slot+1}`);
        button.addEventListener('click',()=>this.capture(device,action,slot,button));keys.append(button);
      }
      if(device==='pad'){
        const pad=create('button','bind-pad',padLabel(this.input.config.pad[action]));pad.dataset.bindAction=action;pad.dataset.bindDevice='pad';pad.setAttribute('aria-label',`${label}, controller`);
        pad.addEventListener('click',()=>this.capture('pad',action,0,pad));row.append(pad);
      }else row.append(keys);
      list.append(row);
    }
    list.scrollTop=scroll;
  }
  capture(device,action,slot,button){
    this.cancelCapture();this.capturing={device,action,slot};this.input.capture=true;this.input.clear();
    const target=Array.from(document.querySelectorAll('[data-bind-action]')).find(node=>node.dataset.bindAction===action&&node.dataset.bindDevice===device&&(device==='pad'||Number(node.dataset.bindSlot)===slot));
    if(target){target.classList.add('listening');target.textContent='Listening…';}
    $('#capture-banner').hidden=false;
    $('#capture-prompt').textContent=device==='keys'?'Press a keyboard key. Esc cancels. Delete clears.':device==='mouse'?'Press a mouse button. Esc cancels. Delete clears.':'Release the controller, then press a button or move a stick. LB + RB cancels; LB + X clears.';
    if(device==='pad'){
      let ready=false,pendingBumper=null;
      const poll=()=>{
        if(this.capturing?.device!=='pad')return;
        const pad=getGamepad();
        if(pad){
          if(!ready){ready=pad.buttons.every(b=>b.value<.4)&&pad.axes.every(a=>Math.abs(a)<.4);this.capturing.ready=ready;}
          else{
            if(pad.buttons[4]?.value>.65&&pad.buttons[5]?.value>.65){this.cancelCapture();this.input.padBlockedUntilNeutral=true;return;}
            if(pad.buttons[4]?.value>.65&&pad.buttons[2]?.value>.65){this.finishCapture(null);return;}
            const bumper=pad.buttons[4]?.value>.65?4:pad.buttons[5]?.value>.65?5:null;
            if(bumper!==null){pendingBumper??={index:bumper,at:performance.now()};if(performance.now()-pendingBumper.at<400){requestAnimationFrame(poll);return;}}
            else if(pendingBumper){this.finishCapture('Button'+pendingBumper.index);return;}
            const button=pad.buttons.findIndex(b=>b.value>.65);
            const axis=pad.axes.findIndex(a=>Math.abs(a)>.65);
            if(button>=0){this.finishCapture(`Button${button}`);return;}
            if(axis>=0){this.finishCapture(`Axis${axis}${pad.axes[axis]>0?'+':'-'}`);return;}
          }
        }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
  }
  cancelCapture(){this.capturing=null;this.input.capture=false;this.input.clear();$('#capture-banner').hidden=true;this.render();}
  finishCapture(binding){
    const {device,action,slot}=this.capturing;
    if(device==='keys'||device==='mouse'){
      const bindings=device==='mouse'?this.input.config.mouseButtons:this.input.config.keys;
      const values=[bindings[action][0]||'',bindings[action][1]||''];values[slot]=binding||'';bindings[action]=values;
    }else{this.input.config.pad[action]=binding;this.input.padBlockedUntilNeutral=true;}
    this.save();this.cancelCapture();
    const label=ACTIONS.find(([a])=>a===action)?.[1]||'Air roll modifier';
    const bindings=device==='mouse'?this.input.config.mouseButtons:this.input.config.keys;
    const conflicts=binding?(device!=='pad'?ACTIONS.filter(([a])=>a!==action&&bindings[a].includes(binding)):ACTIONS.filter(([a])=>a!==action&&this.input.config.pad[a]===binding)):[];
    $('#binding-status').textContent=`${label}: ${binding?(device!=='pad'?keyLabel(binding):padLabel(binding)):'unbound'}.${conflicts.length?` Also used by ${conflicts.map(([,label])=>label).join(', ')}.`:''}`;
  }
}
