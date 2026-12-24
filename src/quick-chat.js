import groups from '../shared/quick-chat.json';
import {keyLabel,padLabel} from './input.js';
export class QuickChat{
  constructor(send,onToggle,input){
    this.send=send;this.onToggle=onToggle;this.input=input;this.enabled=false;this.group=null;this.panel=document.createElement('aside');this.panel.id='quick-chat';this.panel.hidden=true;this.panel.setAttribute('aria-label','Quick chat');
    this.button=document.createElement('button');this.button.id='quick-chat-open';this.button.type='button';this.button.textContent='QUICK CHAT';this.button.hidden=true;this.button.onclick=()=>this.toggle();
    this.log=document.createElement('div');this.log.id='quick-chat-log';this.log.setAttribute('role','log');this.log.setAttribute('aria-live','polite');this.log.setAttribute('aria-relevant','additions');document.body.append(this.panel,this.button,this.log);
    window.addEventListener('keydown',event=>{if(!this.panel.hidden&&event.code==='Escape'){event.preventDefault();event.stopImmediatePropagation();this.hide();}},true);
  }
  setEnabled(enabled){this.enabled=enabled;this.button.hidden=!enabled;if(!enabled){this.hide();this.log.replaceChildren();}}
  toggle(){if(!this.enabled)return;if(!this.panel.hidden){this.hide();return;}this.group=null;this.render();this.onToggle?.(true);}
  choose(index){if(!this.enabled)return;if(this.panel.hidden||this.group===null){this.group=index;this.render();}else{this.send(this.group*4+index);this.hide();}}
  render(){
    this.panel.hidden=false;this.panel.replaceChildren();const heading=document.createElement('div');heading.className='quick-chat-heading';const title=document.createElement('strong');title.textContent=this.group===null?'QUICK CHAT':groups[this.group].label+(groups[this.group].teamOnly?' · TEAM':'');const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label','Close quick chat');close.onclick=()=>this.hide();heading.append(title,close);this.panel.append(heading);
    const items=this.group===null?groups.map(g=>g.label):groups[this.group].messages;
    items.forEach((text,index)=>{const button=document.createElement('button'),hint=document.createElement('kbd'),action=['chatCompliments','chatApologies','chatTeam','chatReactions'][index],pad=this.input.lastDevice==='gamepad'||this.input.config.mode==='gamepad';hint.textContent=pad?padLabel(this.input.config.pad[action]):keyLabel(this.input.config.keys[action][0]);button.append(hint,document.createTextNode(text));button.onclick=()=>this.choose(index);this.panel.append(button);});
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.hide(),5000);
  }
  hide(){clearTimeout(this.timer);const open=!this.panel.hidden;this.panel.hidden=true;this.group=null;if(open)this.onToggle?.(false);}
  receive(event){const row=document.createElement('div'),name=document.createElement('strong'),text=document.createElement('span');name.textContent=(event.teamOnly?'[TEAM] ':'')+event.name+': ';name.dataset.team=String(event.team);text.textContent=event.message;row.append(name,text);this.log.append(row);while(this.log.childElementCount>5)this.log.firstElementChild.remove();setTimeout(()=>row.remove(),8000);}
}
