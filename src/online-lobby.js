import {identity} from './player-identity.js';
const node=(tag,text,className)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;};
export class OnlineLobby{
  constructor({network,onQueue,onCancel,onOpen,onClose,onPractice}){
    this.network=network;this.onQueue=onQueue;this.onCancel=onCancel;this.onOpen=onOpen;this.onClose=onClose;this.onPractice=onPractice;this.isOpen=false;this.stats=null;
    this.panel=node('div');this.panel.id='online-lobby';this.panel.className='hidden';this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-modal','true');this.panel.setAttribute('aria-labelledby','online-title');
    this.panel.innerHTML='<section class="online-card"><div class="online-heading"><div><h2 id="online-title">PLAY ONLINE</h2><p id="online-totals">Connecting to the lobby…</p></div><button id="online-close" aria-label="Close online lobby">×</button></div><form class="online-profile" id="online-profile"><label>Your name<input id="online-name" maxlength="24" autocomplete="nickname" minlength="2" required></label><button>Save name</button><small id="online-profile-stats">Guest profile · saved on this browser</small></form><div id="online-invite" hidden><strong id="online-invite-name"></strong><p id="online-invite-info"></p><button id="online-invite-join">Join room</button></div><div class="online-grid"><section><h3>Find a match</h3><div class="online-playlists"><button data-queue="1v1"><b>1v1</b><span id="online-count-1v1">0 waiting</span><span class="playlist-find">Find match →</span></button><button data-queue="2v2"><b>2v2</b><span id="online-count-2v2">0 waiting</span><span class="playlist-find">Find match →</span></button></div><p class="online-note">Keep practising in freeplay while we find your match. You will enter the match automatically.</p><h3 style="margin-top:24px">Create a room</h3><form id="online-create" class="online-create"><input id="online-room-name" type="text" maxlength="40" placeholder="Room name" required><label>Game mode<select id="online-room-mode"><option>1v1</option><option>2v2</option></select></label><label><span>Private · invite link only</span><input id="online-room-private" type="checkbox"></label><button>Create and join room</button></form></section><section><h3>Open rooms</h3><div id="online-rooms"></div><form id="online-join" class="online-join"><input id="online-room-code" placeholder="Room code or invite link" aria-label="Room code or invite link"><button>Join</button></form><p class="online-note">Rooms start when all slots are filled. Both public and private rooms have invite links.</p></section></div><p id="online-notice" role="status"></p></section>';
    this.bar=node('div');this.bar.id='queue-status';this.bar.hidden=true;this.bar.innerHTML='<span id="queue-text">Finding match…</span><small id="queue-details">You can keep practising</small><button class="queue-copy" hidden>Copy invite</button><button class="queue-lobby">Lobby</button><button class="queue-cancel">Cancel</button>';
    document.body.append(this.panel,this.bar);this.$=selector=>this.panel.querySelector(selector);
    this.$('#online-room-name').required=false;
    const waitMode=node('label',undefined,'online-wait-mode');waitMode.innerHTML='While waiting<select id="online-wait-mode"><option value="wait">Just wait in the lobby</option><option value="practice">Practise in freeplay</option></select>';
    this.$('.online-playlists').after(waitMode);
    this.$('.online-playlists').parentElement.querySelector('.online-note').textContent='Wait here or practise in freeplay. Your match starts automatically when enough players join.';
    this.$('#online-join').nextElementSibling.textContent='Public room codes are their names and can be reused. Private invite codes expire after one match.';
    const environment=node('div');environment.className='room-environment';environment.innerHTML='<label>Lighting<select id="online-room-lighting"><option value="day">Daylight</option><option value="twilight" selected>Twilight</option><option value="night">Night</option></select></label><label>Brightness<output id="online-room-brightness-value">100%</output><input id="online-room-brightness" type="range" min="0.5" max="1.5" step="0.05" value="1"></label>';
    this.$('#online-create').insertBefore(environment,this.$('#online-create button'));this.$('#online-room-brightness').oninput=()=>this.$('#online-room-brightness-value').value=Math.round(Number(this.$('#online-room-brightness').value)*100)+'%';
    const waiting=node('div');waiting.id='online-waiting';waiting.hidden=true;waiting.innerHTML='<strong>Search in progress</strong><button id="online-practice">Practise while waiting</button><button id="online-copy">Copy invite</button><button id="online-cancel">Cancel search</button>';this.$('.online-grid').before(waiting);this.$('#online-copy').onclick=()=>this.copyInvite();this.$('#online-cancel').onclick=()=>this.onCancel();this.$('#online-practice').onclick=()=>this.onPractice?.();
    const hint=node('p','D-pad / arrows move · A / Enter select · B / Esc back · A on a text field opens the keyboard','ui-navigation-hint');this.$('.online-card').append(hint);
    this.$('#online-close').onclick=()=>this.hide();
    for(const button of this.panel.querySelectorAll('[data-queue]'))button.onclick=()=>this.queue({mode:button.dataset.queue});
    this.bar.querySelector('.queue-cancel').onclick=()=>this.onCancel();this.bar.querySelector('.queue-lobby').onclick=()=>this.open();this.bar.querySelector('.queue-copy').onclick=()=>this.copyInvite();
    this.$('#online-profile').onsubmit=async event=>{event.preventDefault();try{await identity.save(this.$('#online-name').value);this.notice('Display name saved.');}catch(error){this.notice(error.message);}};
    identity.addEventListener('change',()=>this.syncProfile());
    this.$('#online-create').onsubmit=event=>{event.preventDefault();this.createRoom();};
    this.$('#online-join').onsubmit=event=>{event.preventDefault();this.joinRoom(this.$('#online-room-code').value);};
    this.$('#online-invite-join').onclick=()=>{if(this.invite)this.queue({mode:this.invite.mode,room:this.invite.id});};
    this.panel.addEventListener('keydown',event=>{if(event.code==='Escape'){event.preventDefault();event.stopPropagation();this.hide();}});
    network.addEventListener('status',()=>{this.updateQueue();this.refresh();});network.addEventListener('matched',()=>this.updateQueue());network.addEventListener('error',()=>this.updateQueue());network.addEventListener('ended',()=>{this.updateQueue();setTimeout(()=>identity.save().catch(()=>{}),2500);});
    network.addEventListener('lobby',event=>{this.stats=event.detail;this.renderStats();this.updateQueue();});
    this.timer=setInterval(()=>{if(!document.hidden)this.refresh();this.updateQueue();},3000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.refresh();});
    identity.ensure().then(()=>{this.syncProfile();this.refresh();}).catch(error=>this.notice(error.message));this.syncProfile();
  }
  notice(text){this.$('#online-notice').textContent=text;}
  syncProfile(){if(document.activeElement!==this.$('#online-name'))this.$('#online-name').value=identity.player?.name||'';this.$('#online-room-name').placeholder=(identity.player?.name||'Your')+' room';this.$('#online-profile-stats').textContent='Saved guest profile · '+(identity.player?.played||0)+' matches · '+(identity.player?.wins||0)+' wins';}
  open(message=''){if(!this.isOpen){this.isOpen=true;this.panel.classList.remove('hidden');this.onOpen?.();}this.notice(message);this.syncProfile();this.refresh();this.$('[data-queue]').focus();}
  hide(){if(!this.isOpen)return;this.isOpen=false;this.panel.classList.add('hidden');this.onClose?.();}
  setOnline(online){const badge=document.querySelector('#online-badge');if(!badge)return;badge.textContent=Number.isInteger(online)?online+' online':'—';badge.setAttribute('aria-label',Number.isInteger(online)?online+' players online':'Online count unavailable');}
  async refresh(){
    if(this.refreshing)return;this.refreshing=true;
    try{const response=await fetch('/api/lobby',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('The lobby is unavailable.');this.stats=await response.json();this.renderStats();if(this.network.room&&this.network.status==='queued'){const room=await this.roomInfo(this.network.room);this.room=room;}}
    catch(error){this.setOnline(null);if(this.isOpen)this.notice(error.message);}finally{this.refreshing=false;this.updateQueue();}
  }
  renderStats(){
    if(!this.stats)return;const s=this.stats;
    this.setOnline(s.online);this.$('#online-totals').textContent=(s.online||0)+' online · '+(s.matches||0)+' active matches';
    for(const mode of ['1v1','2v2'])this.$('#online-count-'+mode).textContent=(s.queues?.[mode]||0)+' waiting';
    const signature=JSON.stringify(s.rooms);if(signature===this.roomSignature)return;this.roomSignature=signature;
    const focused=document.activeElement?.dataset.roomId,rooms=this.$('#online-rooms');
    const existing=new Map(Array.from(rooms.querySelectorAll('.online-room')).map(row=>[row.querySelector('button').dataset.roomId,row]));
    rooms.replaceChildren();
    if(!s.rooms?.length)rooms.append(node('p','No open rooms yet. Create one and invite someone.'));
    for(const room of s.rooms||[]){
      let row=existing.get(room.id);
      if(!row){row=node('div',undefined,'online-room');const info=node('div'),button=node('button','Join');button.dataset.roomId=room.id;info.append(node('strong'),node('small'));row.append(info,button);}
      row.querySelector('strong').textContent=room.name;row.querySelector('small').textContent=room.mode+' · '+room.players+'/'+room.capacity+' players'+(room.environment?' · '+room.environment.timeOfDay:'');
      const button=row.querySelector('button');button.onclick=()=>this.queue({mode:room.mode,room:room.id});rooms.append(row);if(room.id===focused)button.focus();
    }
    if(focused&&!rooms.contains(document.activeElement))this.$('#online-room-code').focus();
  }
  queue(options){this.startedAt=performance.now();this.room=null;this.hide();this.onQueue({...options,practice:this.$('#online-wait-mode').value==='practice'});this.updateQueue();}
  updateQueue(){
    const n=this.network,waiting=['connecting','queued'].includes(n.status);this.bar.hidden=!waiting;this.$('#online-waiting').hidden=!waiting;this.$('#online-copy').hidden=!n.room;if(!waiting)return;
    this.$('#online-practice').textContent=n.queueOptions?.practice?'Just wait in the lobby':'Practise while waiting';
    this.$('#online-waiting strong').textContent=n.room?'Room code: '+n.room:'Finding a '+n.mode+' match';
    const seconds=Math.floor((performance.now()-(this.startedAt||performance.now()))/1000),mode=n.mode||'1v1';
    this.bar.querySelector('#queue-text').textContent=n.status==='connecting'?'Connecting…':n.room?'Room · '+mode+' · '+(this.room?.players?.length||1)+'/'+(mode==='2v2'?4:2):mode+' · '+(this.stats?.queues?.[mode]||1)+' waiting · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    this.bar.querySelector('#queue-details').textContent=this.room?.players?.map(p=>p.name).join(' · ')||(n.queueOptions?.practice?'Practising while you wait':'Waiting for players');
    this.bar.querySelector('.queue-copy').hidden=!n.room;
  }
  async roomInfo(id){const r=await fetch('/api/rooms/'+encodeURIComponent(id),{cache:'no-store'});const body=await r.json();if(!r.ok)throw Error(body.error||'Room unavailable.');return body;}
  async joinRoom(value){
    try{let id=value.trim();try{id=new URL(id).searchParams.get('room')||id;}catch{}if(!id||Array.from(id).length>40)throw Error('Enter a room name, private code or invite link.');const room=await this.roomInfo(id);this.queue({mode:room.mode,room:room.id});}catch(error){this.notice(error.message);}
  }
  async showInvite(id){this.open();try{this.invite=await this.roomInfo(id);this.$('#online-invite').hidden=false;this.$('#online-invite-name').textContent=this.invite.name;this.$('#online-invite-info').textContent=this.invite.mode+' · '+this.invite.players.length+'/'+this.invite.capacity+' players';}catch(error){this.notice(error.message);}}
  async createRoom(){
    try{await identity.ensure();const response=await fetch('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:identity.token,name:this.$('#online-room-name').value||((identity.player?.name||'Driver')+' room'),mode:this.$('#online-room-mode').value,private:this.$('#online-room-private').checked,environment:{timeOfDay:this.$('#online-room-lighting').value,brightness:Number(this.$('#online-room-brightness').value)}})});const room=await response.json();if(!response.ok)throw Error(room.error||'Could not create room.');this.queue({mode:room.mode,room:room.id});}
    catch(error){this.notice(error.message);}
  }
  async copyInvite(){const url=new URL(location.pathname,location.origin);url.searchParams.set('room',this.network.room);try{await navigator.clipboard.writeText(url.href);this.bar.querySelector('.queue-copy').textContent='Copied';setTimeout(()=>this.bar.querySelector('.queue-copy').textContent='Copy invite',1500);}catch{this.open();this.$('#online-room-code').value=url.href;this.$('#online-room-code').select();this.notice('Room code: '+this.network.room+' · Share this code, or copy the selected invite link.');}}
}
