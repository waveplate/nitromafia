import {getGamepad,buttonDown,DirectionRepeat} from './gamepad.js';
import {ScreenKeyboard} from './screen-keyboard.js';
import {directionalTarget} from './menu-navigation.js';
import './ui-gamepad.css';
const textField=node=>node?.tagName==='TEXTAREA'||node?.tagName==='INPUT'&&['text','search','url','email','password','tel','number'].includes(node.type);
const visible=node=>node?.isConnected&&!node.disabled&&!node.matches(':disabled')&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden';
const control='button,input,select,textarea,a[href],[data-ui-scroll]';
export class UiGamepad{
  constructor(){
    this.previous=[];this.selections=new WeakMap();this.verticalRepeat=new DirectionRepeat();this.horizontalRepeat=new DirectionRepeat(330,110);this.deleteRepeat=new DirectionRepeat(350,65);this.keyboard=new ScreenKeyboard();
    this.background=document.hidden||!document.hasFocus();
    window.addEventListener('blur',()=>{this.background=true;this.verticalRepeat.reset();this.horizontalRepeat.reset();});
    window.addEventListener('focus',()=>{this.background=false;});
    document.addEventListener('visibilitychange',()=>{this.background=document.hidden||!document.hasFocus();});
    this.choices=document.createElement('div');this.choices.id='ui-choice-menu';this.choices.hidden=true;this.choices.setAttribute('role','dialog');this.choices.setAttribute('aria-modal','true');this.choices.setAttribute('aria-label','Choose option');document.body.append(this.choices);
    window.addEventListener('keydown',event=>this.key(event),true);
    document.addEventListener('ui-select',event=>{if(this.elements(this.topPanel()).includes(event.detail))this.focus(event.detail);});
    document.addEventListener('focusin',event=>{const panel=this.topPanel();if(panel&&this.elements(panel).includes(event.target))this.select(event.target,panel);});
    document.addEventListener('pointermove',event=>{if(event.movementX||event.movementY)this.pointer(event);});
    document.addEventListener('pointerdown',event=>this.pointer(event),true);
  }
  get mode(){return document.body.dataset.uiInput||'pointer';}
  setMode(mode){
    if(this.mode===mode)return;document.body.dataset.uiInput=mode;
    if(mode==='gamepad'){if(!textField(document.activeElement))document.activeElement?.blur();this.mark(this.selected);}else this.unmark();
  }
  pointer(event){this.setMode('pointer');const panel=this.topPanel(),element=event.target.closest?.(control);if(panel&&this.elements(panel).includes(element))this.select(element,panel);}
  topPanel(){return ['#ui-choice-menu','#screen-keyboard','#text-chat','#radio-panel','#match-players[data-interactive="true"]','#online-lobby','#match-result','#matchmaking','#credits','#pause'].map(s=>document.querySelector(s)).find(p=>p&&!p.hidden&&!p.classList.contains('hidden'));}
  elements(panel){
    if(!panel)return [];const elements=Array.from(panel.querySelectorAll(control)).filter(visible),reset=document.querySelector('#exhaust-preview-reset');if(panel.id==='pause'&&visible(reset))elements.push(reset);return elements;
  }
  unmark(){this.marked?.classList.remove('ui-selected');this.markedRow?.classList.remove('ui-selected-row');this.marked=null;this.markedRow=null;}
  mark(element){
    this.unmark();if(this.mode!=='gamepad'||!visible(element))return;this.marked=element;element.classList.add('ui-selected');
    this.markedRow=element.closest('.setting-row,.control-options label,.online-create label,.online-profile label,.online-wait-mode,.room-environment label,.radio-transport label');this.markedRow?.classList.add('ui-selected-row');
  }
  select(element,panel=this.topPanel(),scroll=false){
    if(!visible(element))return;this.selected=element;if(panel)this.selections.set(panel,element);
    const page=element.closest('[role=tabpanel]');if(page)this.selections.set(page,element);
    if(panel===this.choices)for(const option of panel.querySelectorAll('[role=option]'))option.setAttribute('aria-selected',String(option===element));
    this.mark(element);if(scroll)(this.markedRow||element).scrollIntoView({block:'nearest',inline:'nearest'});
  }
  focus(element){if(!visible(element))return;this.select(element,this.topPanel(),true);if(this.mode!=='gamepad')element.focus({preventScroll:true});}
  current(panel){
    const elements=this.elements(panel),remembered=this.selections.get(panel);if(elements.includes(remembered))return remembered;
    const focused=elements.includes(document.activeElement)?document.activeElement:null;
    const selector=panel.id==='pause'&&document.querySelector('#pause-title').textContent==='PAUSED'?'#resume':panel.id==='online-lobby'?'#online-waiting:not([hidden]) #online-practice,[data-queue]':panel.id==='text-chat'?'input':'[autofocus]';
    const preferred=panel.querySelector(selector);return focused||(visible(preferred)?preferred:null)||elements.find(e=>e.getAttribute('aria-selected')==='true')||elements[0];
  }
  tabs(panel,direction){
    const tabs=Array.from(panel.querySelectorAll('[role=tab]')).filter(visible);if(tabs.length<2)return false;
    const wasTab=this.current(panel)?.getAttribute('role')==='tab',active=tabs.findIndex(t=>t.getAttribute('aria-selected')==='true'),next=tabs[(Math.max(0,active)+direction+tabs.length)%tabs.length];next.click();
    const page=document.getElementById(next.getAttribute('aria-controls')),remembered=page&&this.selections.get(page);
    this.focus(wasTab?next:visible(remembered)?remembered:this.elements(page)[0]||next);return true;
  }
  adjust(target,direction){
    if(target?.tagName==='SELECT'){
      const options=Array.from(target.options).filter(o=>!o.disabled&&!o.parentElement.disabled);if(!options.length)return false;
      const value=options[(options.indexOf(target.selectedOptions[0])+direction+options.length)%options.length].value;
      if(value!==target.value){target.value=value;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));}return true;
    }
    if(target?.type==='checkbox'){if(target.checked!==(direction>0))target.click();return true;}
    if(['range','number'].includes(target?.type)){try{direction>0?target.stepUp():target.stepDown();}catch{return false;}target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));return true;}
    return false;
  }
  move(panel,direction,horizontal=false){
    const current=this.current(panel);if(!current)return;
    if(!horizontal&&current.hasAttribute('data-ui-scroll')&&(direction>0?current.scrollTop+current.clientHeight<current.scrollHeight-2:current.scrollTop>2)){current.scrollBy({top:direction*55});return;}
    if(horizontal&&current.getAttribute('role')==='tab'){this.tabs(panel,direction);return;}if(horizontal&&this.adjust(current,direction))return;
    const elements=this.elements(panel).filter(e=>e.getAttribute('role')!=='tab'||horizontal||e.getAttribute('aria-selected')==='true');
    const bounds=element=>(!horizontal&&element.closest('.setting-row,.control-options label,.online-create label,.online-profile label,.online-wait-mode,.room-environment label')||element).getBoundingClientRect();
    this.focus(directionalTarget(current,elements,direction,horizontal,bounds));
  }
  openChoices(target){
    this.choiceTarget=target;this.choices.replaceChildren();const card=document.createElement('section');card.className='ui-choice-card';const title=document.createElement('h2');title.textContent=target.getAttribute('aria-label')||target.labels?.[0]?.firstChild?.textContent.trim()||'Choose option';card.append(title);
    const list=document.createElement('div');list.className='ui-choice-options';list.setAttribute('role','listbox');list.setAttribute('aria-label',title.textContent);let selected;
    for(const option of target.options){
      if(option.disabled||option.parentElement.disabled)continue;const button=document.createElement('button');button.type='button';button.textContent=option.textContent;button.setAttribute('role','option');button.setAttribute('aria-selected',String(option.selected));
      button.onclick=()=>{if(target.value!==option.value){target.value=option.value;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));}this.closeChoices();};list.append(button);if(option.selected)selected=button;
    }
    const hint=document.createElement('p');hint.textContent='↑ / ↓ Choose · A / Enter Confirm · B / Esc Cancel';card.append(list,hint);this.choices.append(card);this.choices.hidden=false;this.focus(selected||list.firstElementChild);
  }
  closeChoices(){const target=this.choiceTarget;this.choices.hidden=true;this.choiceTarget=null;if(visible(target))this.focus(target);}
  closeOverlays(){if(!this.choices.hidden)this.closeChoices();this.keyboard.close(false);}
  activate(target,gamepad=false){if(!visible(target))return;if(gamepad&&textField(target)){this.keyboard.open(target);return;}if(target.tagName==='SELECT'){this.openChoices(target);return;}if(textField(target)){target.form?.requestSubmit();return;}target.click();}
  back(){if(!this.choices.hidden)this.closeChoices();else if(this.keyboard.isOpen)this.keyboard.close(false);else this.onBack?.();}
  key(event){
    this.setMode('keyboard');const panel=this.topPanel();if(!panel||this.captureCheck?.()||this.capturing||event.ctrlKey&&event.code!=='Tab'||event.metaKey)return;
    if(this.keyboard.key(event)){event.preventDefault();event.stopImmediatePropagation();return;}
    if(!textField(event.target)&&this.onShortcut?.(event)){event.preventDefault();event.stopImmediatePropagation();return;}
    if(this.elements(panel).includes(event.target))this.select(event.target,panel);
    if(event.code==='Tab'&&!event.ctrlKey){const elements=this.elements(panel),index=elements.indexOf(this.current(panel));this.focus(elements[(index+(event.shiftKey?-1:1)+elements.length)%elements.length]);event.preventDefault();event.stopImmediatePropagation();return;}
    if(event.altKey&&event.code.startsWith('Arrow')||['PageUp','PageDown'].includes(event.code)){if(this.onOrbit?.(event.code==='ArrowLeft'?-1:event.code==='ArrowRight'?1:0,event.code==='ArrowUp'?-1:event.code==='ArrowDown'?1:0,event.code==='PageUp'?-1:event.code==='PageDown'?1:0,.12)){event.preventDefault();event.stopImmediatePropagation();return;}}
    if(textField(event.target)&&event.code!=='Escape'&&!(event.ctrlKey&&event.code==='Tab'))return;
    let handled=true;
    if(event.code==='Escape')this.back();
    else if(event.code==='Tab'&&event.ctrlKey||['BracketLeft','BracketRight'].includes(event.code))handled=this.tabs(panel,event.code==='BracketLeft'||event.shiftKey?-1:1);
    else if(event.code==='ArrowUp'||event.code==='ArrowDown')this.move(panel,event.code==='ArrowDown'?1:-1);
    else if(event.code==='ArrowLeft'||event.code==='ArrowRight')this.move(panel,event.code==='ArrowRight'?1:-1,true);
    else if(['Enter','NumpadEnter','Space'].includes(event.code)){if(!event.repeat)this.activate(this.current(panel));}
    else handled=false;if(handled){event.preventDefault();event.stopImmediatePropagation();}
  }
  update(panel,capturing,onBack,dt=1/60){
    this.capturing=capturing;this.onBack=onBack;panel=this.topPanel()||panel;const pad=getGamepad(),now=performance.now();
    const down=index=>buttonDown(pad,index),pressed=index=>down(index)&&!this.previous[index];
    const rawY=Math.abs(pad?.axes[1]||0)>.55?pad.axes[1]:(pad?.axes[7]||0),vertical=down(12)||down(13)?Number(down(13))-Number(down(12)):Math.abs(rawY)>.55?Math.sign(rawY):0;
    const rawX=Math.abs(pad?.axes[0]||0)>.55?pad.axes[0]:(pad?.axes[6]||0),horizontal=down(14)||down(15)?Number(down(15))-Number(down(14)):Math.abs(rawX)>.55?Math.sign(rawX):0;
    if(pad&&(vertical||horizontal||pad.buttons.some((_,index)=>pressed(index)))&&!this.background&&document.hasFocus()&&!document.hidden)this.setMode('gamepad');
    if(panel!==this.panel){this.verticalRepeat.reset();this.horizontalRepeat.reset();}
    if(panel){const current=this.current(panel);if(this.selected!==current||panel!==this.panel)this.select(current,panel,this.mode==='gamepad');}else{this.unmark();this.selected=null;}
    let accepted=false;
    if(pad&&!this.background&&!document.hidden&&document.hasFocus()&&!capturing){
      if(panel){
        const move=this.verticalRepeat.read(vertical,now),adjust=this.horizontalRepeat.read(horizontal,now);if(move)this.move(panel,move);if(adjust)this.move(panel,adjust,true);
        const typing=this.keyboard.isOpen;
        if(typing){if(this.deleteRepeat.read(Number(down(2)),now))this.keyboard.edit('delete');if(pressed(3))this.keyboard.edit('space');if(pressed(9))this.keyboard.close(true);if(pressed(4)||pressed(5))this.keyboard.edit('case');}
        else if(panel!==this.choices){this.deleteRepeat.reset();if(pressed(4))this.tabs(panel,-1);if(pressed(5))this.tabs(panel,1);if(pressed(11))this.onMenuRadio?.();if((panel.id==='match-players'&&pressed(4))||(panel.id==='pause'&&pressed(8)))this.onPlayers?.();this.onOrbit?.(Math.abs(pad.axes[2]||0)>.15?pad.axes[2]:0,Math.abs(pad.axes[3]||0)>.15?pad.axes[3]:0,(pad.buttons[7]?.value||0)-(pad.buttons[6]?.value||0),dt);}
        if(pressed(0))this.activate(this.current(panel),true);if(pressed(1)||pressed(9)&&!typing)this.back();
      }else{
        const advice=document.querySelector('#performance-advice');if(advice&&!advice.hidden&&down(4)&&pressed(8)){advice.querySelector('[data-performance=auto]').click();accepted=true;}if(pressed(11)&&this.onMainMenuRadio?.())accepted=true;
      }
    }else{this.verticalRepeat.reset();this.horizontalRepeat.reset();}
    this.panel=panel;this.previous=pad?.buttons.map(b=>b.pressed||b.value>.5)||[];return !!panel||accepted;
  }
}
