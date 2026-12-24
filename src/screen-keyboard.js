import {selectMenuControl} from './menu-navigation.js';
const rows=['1234567890','qwertyuiop','asdfghjkl','zxcvbnm','_-./:@?=&'];
export class ScreenKeyboard{
  constructor(){
    this.panel=document.createElement('div');this.panel.id='screen-keyboard';this.panel.hidden=true;this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-modal','true');this.panel.setAttribute('aria-labelledby','screen-keyboard-title');
    this.panel.innerHTML='<section class="screen-keyboard-card"><h2 id="screen-keyboard-title">Enter text</h2><output id="screen-keyboard-text"></output><div class="screen-keyboard-keys"></div><div class="screen-keyboard-actions"><button data-edit="case">Shift</button><button data-edit="space">Space [Y]</button><button data-edit="delete">Delete [X]</button><button data-edit="cancel">Cancel [B]</button><button data-edit="done">Done [Menu]</button></div><p>D-pad / arrows move · A / Enter select · Keyboard typing also works</p></section>';
    const keys=this.panel.querySelector('.screen-keyboard-keys');
    for(const row of rows){const line=document.createElement('div');for(const letter of row){const button=document.createElement('button');button.type='button';button.textContent=letter;button.dataset.letter=letter;button.onclick=()=>this.insert(this.upper?letter.toUpperCase():letter);line.append(button);}keys.append(line);}
    for(const button of this.panel.querySelectorAll('[data-edit]'))button.onclick=()=>this.edit(button.dataset.edit);
    document.body.append(this.panel);
  }
  get isOpen(){return !this.panel.hidden;}
  open(target){this.target=target;this.value=target.value;this.numeric=target.type==='number';this.upper=false;this.limit=target.maxLength>0?target.maxLength:160;this.panel.hidden=false;this.panel.querySelector('h2').textContent=target.getAttribute('aria-label')||target.labels?.[0]?.textContent.trim()||target.placeholder||'Enter text';for(const button of this.panel.querySelectorAll('[data-letter]'))button.disabled=this.numeric&&!/^[0-9.\-]$/.test(button.dataset.letter);this.sync();selectMenuControl(this.panel.querySelector('[data-letter]:not(:disabled)'));}
  sync(){this.panel.querySelector('output').textContent=this.value+'▏';for(const button of this.panel.querySelectorAll('[data-letter]'))button.textContent=this.upper?button.dataset.letter.toUpperCase():button.dataset.letter;}
  insert(text){if(this.numeric&&!/^[0-9.\-]+$/.test(text))return;this.value=(this.value+text).slice(0,this.limit);this.sync();}
  edit(action){if(action==='case'){this.upper=!this.upper;this.sync();}else if(action==='space')this.insert(' ');else if(action==='delete'){this.value=Array.from(this.value).slice(0,-1).join('');this.sync();}else if(action==='done'||action==='cancel')this.close(action==='done');}
  close(save=false){if(!this.isOpen)return;this.panel.hidden=true;if(save&&this.target?.isConnected){this.target.value=this.value;this.target.dispatchEvent(new Event('input',{bubbles:true}));this.target.dispatchEvent(new Event('change',{bubbles:true}));}if(this.target?.isConnected)selectMenuControl(this.target);}
  key(event){if(!this.isOpen)return false;if(event.code==='Backspace'){this.edit('delete');return true;}if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){this.insert(event.key);return true;}return false;}
}
