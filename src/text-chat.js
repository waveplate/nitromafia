export class TextChat{
  constructor(send,onToggle){
    this.send=send;this.onToggle=onToggle;this.enabled=false;
    this.panel=document.createElement('form');this.panel.id='text-chat';this.panel.hidden=true;this.panel.setAttribute('aria-label','Text chat');
    this.panel.innerHTML='<label>Send to<select aria-label="Chat audience"><option value="all">Everyone</option><option value="team">Team only</option></select></label><input type="text" aria-label="Chat message" placeholder="Type a message…" maxlength="560" autocomplete="off"><button type="submit">Send</button><button type="button" aria-label="Close text chat">×</button><small>Enter to send · Esc to close · 280 characters</small>';
    this.field=this.panel.querySelector('input');this.audience=this.panel.querySelector('select');
    this.field.oninput=()=>{const characters=Array.from(this.field.value);if(characters.length>280)this.field.value=characters.slice(0,280).join('');};
    this.panel.onsubmit=event=>{event.preventDefault();if(this.field.value.trim())this.send(this.field.value,this.audience.value==='team');this.hide();};
    this.panel.querySelector('[type=button]').onclick=()=>this.hide();
    this.button=document.createElement('button');this.button.id='text-chat-open';this.button.textContent='TEXT CHAT · ENTER';this.button.hidden=true;this.button.onclick=()=>this.show();
    document.body.append(this.panel,this.button);
  }
  get isOpen(){return !this.panel.hidden;}
  setEnabled(enabled){this.enabled=enabled;this.button.hidden=!enabled;if(!enabled)this.hide();}
  show(teamOnly=false){if(!this.enabled)return;this.audience.value=teamOnly?'team':'all';this.panel.hidden=false;this.onToggle(true);this.field.focus();}
  hide(){if(!this.isOpen)return;this.panel.hidden=true;this.field.value='';this.field.blur();this.onToggle(false);}
}
