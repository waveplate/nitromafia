import './radio.css';
import { RADIO_CONFIG } from './features.js';

const duration=ms=>{const s=Math.floor(Math.max(0,Number(ms)||0)/1000);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
const artists=track=>Array.isArray(track?.artists)?track.artists.join(', '):'';
function imageUrl(value){try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}}

export class RadioWidget{
  constructor({onOpen=()=>{},onClose=()=>{},config=RADIO_CONFIG}={}){
    this.config=config;this.onOpen=onOpen;this.onClose=onClose;this.isOpen=false;this.wantedPlayback=false;this.busy=false;this.tab='search';
    this.playbackEnabled=true;try{this.playbackEnabled=localStorage.getItem('nitromafia-radio-playing')!=='false';}catch{}
    this.autoplayPending=this.playbackEnabled;this.playbackEpoch=0;
    this.abort=new AbortController();this.results=[];this.queue=[];this.current=null;this.noticeAt=-Infinity;
    this.audio=new Audio();this.audio.preload='none';
    let volume=.4;try{const saved=localStorage.getItem('nitromafia-radio-volume');if(saved!==null)volume=Math.max(0,Math.min(1,Number(saved)||0));}catch{}
    this.audio.volume=volume;
    this.toggle=document.createElement('button');this.toggle.id='radio-toggle';this.toggle.type='button';this.toggle.setAttribute('aria-controls','radio-panel');this.toggle.setAttribute('aria-expanded','false');this.toggle.title='Show/hide music player (M)';
    this.toggle.innerHTML='<span class="radio-toggle-label"><span aria-hidden="true">♫</span> MUSIC</span>';
    this.panel=document.createElement('section');this.panel.id='radio-panel';this.panel.hidden=true;this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-labelledby','radio-heading');
    this.panel.innerHTML=`
      <div class="radio-heading"><div><small>SPOTIFM / LIVE RADIO</small><h2 id="radio-heading">MUSIC</h2></div><button id="radio-close" type="button" aria-label="Hide music player">×</button></div>
      <div class="radio-now"><div id="radio-cover-placeholder" aria-hidden="true">♫</div><img id="radio-cover" hidden alt="" referrerpolicy="no-referrer"><div><strong id="radio-track">Live radio</strong><span id="radio-artists">Connect to see the current track.</span></div></div>
      <div class="radio-progress"><progress id="radio-progress" max="1" value="0" aria-label="Current track progress"></progress><span id="radio-time">LIVE</span></div>
      <div class="radio-transport"><button id="radio-listen" type="button">▶ LISTEN</button><label for="radio-volume">VOLUME</label><input id="radio-volume" type="range" min="0" max="1" step="0.05" aria-label="Music volume"><output id="radio-volume-value"></output></div>
      <p id="radio-playback-status">Listen starts the live stream. Hiding this player keeps it playing.</p>
      <div class="radio-tabs" role="tablist" aria-label="Music browser"><button id="radio-tab-search" type="button" role="tab" aria-selected="true" aria-controls="radio-search-view">SEARCH</button><button id="radio-tab-queue" type="button" role="tab" aria-selected="false" aria-controls="radio-queue-view">QUEUE <span id="radio-queue-count">0</span></button></div>
      <div id="radio-search-view" role="tabpanel" aria-labelledby="radio-tab-search"><form id="radio-search-form"><input id="radio-search" type="search" maxlength="200" placeholder="Search songs or artists…" aria-label="Search songs or artists" autocomplete="off"><button type="submit">FIND</button></form><div id="radio-search-results" class="radio-tracks"><p class="radio-empty">Find a song to play or add to the station queue.</p></div></div>
      <div id="radio-queue-view" role="tabpanel" aria-labelledby="radio-tab-queue" hidden><div id="radio-queue" class="radio-tracks"></div></div>
      <p id="radio-notice" role="status"></p><p class="radio-shared">Play and queue control the shared radio station.</p>`;
    this.mini=document.createElement('span');this.mini.id='radio-mini';this.mini.hidden=true;this.mini.setAttribute('aria-label','Now playing');
    this.mini.innerHTML='<span id="radio-mini-open"><span class="radio-mini-art"><span id="radio-mini-placeholder" aria-hidden="true">♫</span><img id="radio-mini-cover" hidden alt="" referrerpolicy="no-referrer"></span><span class="radio-mini-info"><strong id="radio-mini-track">Live radio</strong><span id="radio-mini-artists">Connecting to the station…</span></span></span>';
    this.toggle.append(this.mini);document.body.append(this.toggle,this.panel);this.$=selector=>this.panel.querySelector(selector);this.mini$=selector=>this.mini.querySelector(selector);
    this.$('#radio-queue').tabIndex=0;this.$('#radio-queue').dataset.uiScroll='';this.$('#radio-queue').setAttribute('aria-label','Queued songs. Up and down scroll.');
    const hint=document.createElement('p');hint.className='ui-navigation-hint';hint.textContent='LB / RB or [ / ]: Search / Queue · A on search: text keyboard · B / Esc: close';this.panel.append(hint);
    this.$('#radio-volume').value=volume;this.$('#radio-volume-value').value=`${Math.round(volume*100)}%`;
    this.toggle.addEventListener('click',()=>this.isOpen?this.hide():this.show());this.$('#radio-close').addEventListener('click',()=>this.hide());
    this.$('#radio-listen').addEventListener('click',()=>this.wantedPlayback?this.stopListening():this.startListening());
    this.$('#radio-volume').addEventListener('input',event=>{this.audio.volume=Number(event.target.value);this.$('#radio-volume-value').value=`${Math.round(this.audio.volume*100)}%`;try{localStorage.setItem('nitromafia-radio-volume',this.audio.volume);}catch{}});
    this.$('#radio-search-form').addEventListener('submit',event=>{event.preventDefault();this.search();});
    for(const tab of ['search','queue'])this.$(`#radio-tab-${tab}`).addEventListener('click',()=>this.selectTab(tab));
    this.panel.addEventListener('keydown',event=>{event.stopPropagation();if(event.code==='Escape'){event.preventDefault();this.hide();}});
    this.playbackGesture=event=>{if(!event.isTrusted||event.target.closest?.('#radio-listen')||document.body.classList.contains('booting'))return;this.startDefaultPlayback();};
    for(const type of ['pointerdown','keydown'])window.addEventListener(type,this.playbackGesture,true);
    if(this.autoplayPending)this.$('#radio-playback-status').textContent='Music enabled · starts with your first click or key press.';
    this.audio.addEventListener('playing',()=>{if(this.wantedPlayback){this.playing=true;this.$('#radio-playback-status').textContent='LIVE · Listening to the station';this.updateMini();}});
    this.audio.addEventListener('pause',()=>{this.playing=false;this.updateMini();});
    this.audio.addEventListener('waiting',()=>{if(this.wantedPlayback)this.$('#radio-playback-status').textContent='Buffering the live stream…';});
    this.audio.addEventListener('error',()=>{if(this.wantedPlayback){this.stopListening({remember:false});this.notice('The live stream could not connect. Press Listen to retry.',true);}});
    this.audio.addEventListener('ended',()=>{if(this.wantedPlayback){this.stopListening({remember:false});this.notice('The stream ended. Press Listen to reconnect.',true);}});
    this.timer=setInterval(()=>{if(!document.hidden)this.refresh();},10000);
    this.progressTimer=setInterval(()=>this.updateProgress(),1000);
    this.refresh();
  }
  updateMini(){const visible=!!this.current?.track_name&&(this.wantedPlayback||this.playbackEnabled);this.mini.hidden=!visible;this.toggle.classList.toggle('has-track',visible);this.toggle.querySelector('.radio-toggle-label').hidden=visible;}
  show(){if(this.isOpen||document.body.classList.contains('booting'))return;this.isOpen=true;this.updateMini();this.onOpen();this.panel.hidden=false;this.toggle.setAttribute('aria-expanded','true');this.$('#radio-search').focus();this.refresh();}
  hide(){if(!this.isOpen)return;this.isOpen=false;this.panel.hidden=true;this.updateMini();this.toggle.setAttribute('aria-expanded','false');this.searchAbort?.abort();this.onClose();this.toggle.focus();}
  selectTab(tab){this.tab=tab;for(const name of ['search','queue']){this.$(`#radio-${name}-view`).hidden=name!==tab;this.$(`#radio-tab-${name}`).setAttribute('aria-selected',String(name===tab));}if(tab==='queue')this.refresh();}
  notice(message,error=false,passive=false){
    if(passive&&performance.now()-this.noticeAt<6000)return;
    if(!passive)this.noticeAt=performance.now();this.$('#radio-notice').textContent=message;this.$('#radio-notice').classList.toggle('error',error);
  }
  async request(path,signal){
    const url=new URL(`${this.config.apiBase.replace(/\/$/,'')}${path}`);
    try{
      const response=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(12000),...(signal?[signal]:[])])});
      const body=await response.json().catch(()=>null);
      if(!response.ok)throw new Error(body?.error||(response.status===429?'Radio search is rate limited. Try again shortly.':`Radio request failed (${response.status}).`));
      if(body===null)throw new Error('The radio API returned an invalid response.');return body;
    }catch(error){
      if(error.name==='TypeError')throw new Error(`Cannot reach the radio API. Its CORS settings must allow ${location.origin}.`);
      if(error.name==='TimeoutError')throw new Error('The radio request timed out. Try again.');throw error;
    }
  }
  async refresh(){
    if(this.abort.signal.aborted)return;if(this.refreshing){this.refreshPending=true;return;}this.refreshing=true;
    try{
      const jobs=[this.request('/np').then(track=>this.setNowPlaying(track))];
      if(this.isOpen)jobs.push(this.request('/queue').then(queue=>{this.queue=Array.isArray(queue)?queue:[];this.renderQueue();}));
      const outcomes=await Promise.allSettled(jobs),failure=outcomes.find(result=>result.status==='rejected');
      if(failure&&!this.abort.signal.aborted)this.notice(failure.reason.message,true,true);
      else if(!failure&&this.$('#radio-notice').classList.contains('error'))this.notice('',false,true);
    }finally{this.refreshing=false;if(this.refreshPending){this.refreshPending=false;this.refresh();}}
  }
  setNowPlaying(track){
    if(!track||typeof track!=='object')return;this.current={...track,received:performance.now()};
    this.$('#radio-track').textContent=track.track_name||'Live radio';this.$('#radio-artists').textContent=artists(track)||'Waiting for the next track';
    const cover=imageUrl(track.cover_url),image=this.$('#radio-cover');
    image.hidden=!cover;this.$('#radio-cover-placeholder').hidden=!!cover;if(cover&&image.src!==cover)image.src=cover;
    this.mini$('#radio-mini-track').textContent=track.track_name||'Live radio';this.mini$('#radio-mini-artists').textContent=artists(track)||'Waiting for the next track';
    const miniImage=this.mini$('#radio-mini-cover');miniImage.hidden=!cover;this.mini$('#radio-mini-placeholder').hidden=!!cover;if(cover&&miniImage.src!==cover)miniImage.src=cover;
    this.updateProgress();this.updateMini();
  }
  updateProgress(){
    const track=this.current;if(!track){this.$('#radio-time').textContent='LIVE';return;}
    const max=Number(track.track_duration_ms)||Number(track.duration_ms)||0,position=Math.min(max||Infinity,(Number(track.position_ms)||0)+(track.status!=='paused'?performance.now()-track.received:0));
    this.$('#radio-progress').max=max||1;this.$('#radio-progress').value=max?position:0;this.$('#radio-time').textContent=max?`${duration(position)} / ${duration(max)}`:'LIVE';
  }
  startDefaultPlayback(){if(this.playbackEnabled&&this.autoplayPending)this.startListening({automatic:true});}
  togglePlayback(){if(this.wantedPlayback||this.autoplayPending)this.stopListening();else this.startListening();}
  async startListening({automatic=false}={}){
    if(this.abort.signal.aborted)return;
    if(!automatic){this.playbackEnabled=true;try{localStorage.setItem('nitromafia-radio-playing','true');}catch{}}
    this.autoplayPending=false;
    if(this.wantedPlayback&&this.audio.src===this.config.streamUrl)return;
    const epoch=++this.playbackEpoch;this.wantedPlayback=true;this.toggle.classList.add('is-playing');this.$('#radio-listen').textContent='Ⅱ PAUSE';this.$('#radio-playback-status').textContent='Connecting to the live stream…';
    this.audio.src=this.config.streamUrl;this.audio.load();
    this.refresh();
    try{await this.audio.play();}catch(error){if(epoch===this.playbackEpoch&&this.wantedPlayback&&error.name!=='AbortError'){
      this.stopListening({remember:false});
      if(error.name==='NotAllowedError'){this.autoplayPending=this.playbackEnabled;this.$('#radio-playback-status').textContent='Music enabled · click or press a key to start playback.';}
      else this.notice('The live stream could not start. Press Listen to retry.',true);
    }}
  }
  stopListening({remember=true}={}){this.playbackEpoch++;this.autoplayPending=false;if(remember){this.playbackEnabled=false;try{localStorage.setItem('nitromafia-radio-playing','false');}catch{}}this.wantedPlayback=false;this.playing=false;this.updateMini();this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.toggle.classList.remove('is-playing');this.$('#radio-listen').textContent='▶ LISTEN';this.$('#radio-playback-status').textContent='Listening paused · Press Listen to join the live stream.';}
  async search(){
    const query=this.$('#radio-search').value.trim();if(!query)return;
    this.searchAbort?.abort();const controller=new AbortController();this.searchAbort=controller;
    this.$('#radio-search-results').replaceChildren(this.empty('Searching…'));
    try{
      const results=await this.request(`/search/track/10?q=${encodeURIComponent(query)}`,controller.signal);
      if(controller!==this.searchAbort||controller.signal.aborted)return;
      this.results=Array.isArray(results)?results.filter(track=>typeof track?.track_id==='string'):[];this.renderSearch();this.notice(this.results.length?`${this.results.length} songs found.`:'No matching songs found.');
    }catch(error){if(controller.signal.aborted)return;this.$('#radio-search-results').replaceChildren(this.empty('Search is unavailable.'));this.notice(error.message,true);}
  }
  empty(text){const p=document.createElement('p');p.className='radio-empty';p.textContent=text;return p;}
  row(track,queued=false){
    const row=document.createElement('div');row.className='radio-track-row';
    const cover=imageUrl(track.cover_url);if(cover){const img=document.createElement('img');img.src=cover;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';row.append(img);}
    const info=document.createElement('div');info.className='radio-track-info';const title=document.createElement('strong'),by=document.createElement('span');title.textContent=track.track_name||'Unknown track';by.textContent=artists(track);info.append(title,by);row.append(info);
    if(queued){const label=document.createElement('span');label.className='radio-queued';label.textContent='QUEUED';row.append(label);return row;}
    const actions=document.createElement('div');actions.className='radio-track-actions';
    for(const [type,label] of [['play','PLAY'],['queue','+ QUEUE']]){const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.radioAction=type;button.dataset.radioTrack=track.track_id+':'+type;button.disabled=this.busy;button.setAttribute('aria-label',`${type==='play'?'Play':'Queue'} ${track.track_name||'song'}`);button.addEventListener('click',()=>this.choose(track,type));actions.append(button);}
    row.append(actions);return row;
  }
  renderSearch(){const results=this.$('#radio-search-results'),active=document.activeElement,restore=results.contains(active)||active===document.body&&!!this.searchFocus;if(active?.dataset.radioTrack)this.searchFocus=active.dataset.radioTrack;results.replaceChildren(...(this.results.length?this.results.map(track=>this.row(track)):[this.empty('No matching songs found.')]));if(restore&&!this.busy&&this.isOpen)Array.from(results.querySelectorAll('button')).find(b=>b.dataset.radioTrack===this.searchFocus)?.focus();}
  renderQueue(){this.$('#radio-queue-count').textContent=this.queue.length;this.$('#radio-queue').replaceChildren(...(this.queue.length?this.queue.map(track=>this.row(track,true)):[this.empty('The request queue is empty. The station continues its playlist.')]));}
  async choose(track,type){
    if(this.busy||!['play','queue'].includes(type)||!/^[A-Za-z0-9]{1,128}$/.test(track.track_id))return;
    this.busy=true;this.renderSearch();this.notice(type==='play'?'Requesting playback…':'Adding to the station queue…');
    // Start within the click gesture so browser autoplay policies are respected.
    if(type==='play')this.startListening();
    try{
      const result=await this.request(`/${type}/track/${encodeURIComponent(track.track_id)}`);
      if(type==='play'){this.setNowPlaying(result);if(this.wantedPlayback)this.startListening();}
      this.notice(type==='play'?`Playing ${track.track_name}.`:`Queued ${track.track_name}.`);await this.refresh();
    }catch(error){if(!this.abort.signal.aborted)this.notice(error.message,true);}
    finally{this.busy=false;if(!this.abort.signal.aborted)this.renderSearch();}
  }
  destroy(){this.hide();this.abort.abort();this.searchAbort?.abort();clearInterval(this.timer);clearInterval(this.progressTimer);for(const type of ['pointerdown','keydown'])window.removeEventListener(type,this.playbackGesture,true);this.stopListening({remember:false});this.panel.remove();this.toggle.remove();this.mini.remove();}
}
