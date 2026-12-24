import { GameScene } from './scene.js';
import { Input, keyLabel, padLabel } from './input.js';
import { ControlSettings } from './control-settings.js';
import { GameAudio } from './audio.js';
import { ConsoleMenu } from './console-menu.js';
import { GraphicsSettings } from './graphics.js';
import { UiGamepad } from './ui-gamepad.js';
import { Multiplayer } from './multiplayer.js';
import { ClientPrediction } from './client-prediction.js';
import { RADIO_ENABLED } from './features.js';
import { SystemOptions } from './system-options.js';
import { OnlineLobby } from './online-lobby.js';
import { PerformanceCoach } from './performance-coach.js';
import { QuickChat } from './quick-chat.js';
import { TextChat } from './text-chat.js';
import { MatchAppearance } from './match-appearance.js';
import { CAMERA_DEFAULTS, CAMERA_FIELDS } from './chase-camera.js';
import { MatchPlayers } from './match-players.js';

const $=selector=>document.querySelector(selector);
const settings={unlimited:true,fov:105,timeScale:1,sound:true};
try{Object.assign(settings,JSON.parse(localStorage.getItem('nitromafia-settings')||'{}'));}catch{}
settings.fov=Math.max(80,Math.min(115,Number(settings.fov)||105));settings.timeScale=[1,.75,.5].includes(Number(settings.timeScale))?Number(settings.timeScale):1;
const savedCamera=settings.camera;
settings.camera={...CAMERA_DEFAULTS};
for(const {key,min,max} of CAMERA_FIELDS){
  if(Number.isFinite(savedCamera?.[key]))settings.camera[key]=Math.max(min,Math.min(max,savedCamera[key]));
}
let scene,consoleMenu,sim,state,started=false,paused=false,ballCam=true,snapCamera=true,accumulator=0,elapsed=0,goals=0,goalDelay=0,lastHit=0,toastTimeout;
let lastTime=performance.now(),fpsTime=0,fpsFrames=0,lastHud=0;
let lastRenderAt=0,renderDeadline=0,lastFrameLimit=null;
let network,gameMode='freeplay',onlineStarting=false,goalTimeout;
let radio,radioResume=false,systemOptions,lobby,lobbyResume=false;
let matchPlayers,playersResume=false;
const uiGamepad=new UiGamepad();
const sound=new GameAudio();
sound.setEnabled(settings.sound);
const input=new Input(action);
uiGamepad.captureCheck=()=>input.capture;
uiGamepad.onShortcut=event=>{if(event.repeat||event.ctrlKey||event.altKey||event.metaKey||event.code==='Escape')return false;for(const name of ['radio','music'])if(input.config.keys[name].includes(event.code)){action(name);return true;}return false;};
uiGamepad.onMenuRadio=()=>{if(radio)action('radio');};
uiGamepad.onMainMenuRadio=()=>{if(!started&&radio){radio.show();return true;}return false;};
uiGamepad.onPlayers=()=>matchPlayers?.toggle(true);
uiGamepad.onOrbit=(x,y,zoom,dt)=>scene?.orbitExhaust(x,y,zoom,dt);
const quickChat=new QuickChat(id=>network?.sendQuickChat(id),open=>{input.mouseOverlay=open;if(open)input.releaseMouseLock();},input);
const textChat=new TextChat((message,team)=>network?.sendTextChat(message,team),open=>{
  if(open)quickChat.hide();input.mouseOverlay=open;input.enabled=started&&!paused&&!open;input.clear();network?.releaseInput();
  if(open)input.releaseMouseLock();else if(input.enabled)input.requestMouseLock();
});
const controlSettings=new ControlSettings(input,updateControlLabels);
systemOptions=new SystemOptions({
  input,
  controlSettings,
  music:()=>radio,
  onEngineChange:config=>sound.generatedEngine?.configure(config),
  engineAudio:sound,
  onExhaustChange:config=>scene?.configureExhaust(config),
  exhaustRef:()=>scene?.carVisual?.exhaust,
  sceneRef:()=>scene,
  onExhaustPreviewChange:enabled=>{if(!enabled)snapCamera=true;if(!started&&!enabled&&consoleMenu)consoleMenu.dirty=true;}
});
const graphics=new GraphicsSettings(config=>{scene?.applyGraphics(config);if(consoleMenu)consoleMenu.dirty=true;});
const performanceCoach=new PerformanceCoach(graphics,()=>{pause(true);systemOptions.selectTab('graphics');});
const matchAppearance=new MatchAppearance(()=>scene,graphics);
const emptyControls={throttle:0,steer:0,pitch:0,yaw:0,roll:0,jump:0,boost:0,slide:0,rear:false,lookX:0,lookY:0};
function readState(){const pointer=sim._sim_state();return new Float32Array(sim.HEAPF32.buffer,pointer,256);}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>$('#toast').classList.remove('show'),1800);}
function saveSettings(){try{localStorage.setItem('nitromafia-settings',JSON.stringify(settings));}catch{}}
function reset(preserveInput=false){if(gameMode==='online'&&started)return;sim._sim_reset();state=readState();scene.setState(state,true);scene.clearGoal();if(!preserveInput)input.clear();accumulator=0;snapCamera=true;goalDelay=0;lastHit=state[37];$('#goal-banner').classList.remove('show');}
function pause(value,showSettings=true){
  textChat.hide();
  if(value&&matchPlayers?.isOpen&&!matchPlayers.interactive)matchPlayers.hide();
  quickChat.hide();
  if(!value){systemOptions?.cancelCapture();systemOptions?.setEnginePreview(false);systemOptions?.setExhaustPreview(false);}
  if(!started){$('#pause').classList.toggle('hidden',!value);updateSettingsLabels();if(!value)consoleMenu?.buttons[consoleMenu.selected]?.focus();return;}
  paused=value;input.enabled=!paused;input.clear();accumulator=0;
  input.menuActive=paused||!!lobby?.isOpen||!!radio?.isOpen||uiGamepad.keyboard.isOpen;
  if(paused)input.releaseMouseLock();else input.requestMouseLock();
  if(paused)network?.releaseInput();
  $('#pause').classList.toggle('hidden',!paused||!showSettings);$('#pause-button').textContent=paused?'▶':'Ⅱ';
  updateSettingsLabels();
  if(paused&&showSettings)uiGamepad.focus($('#resume'));
  if(!paused&&settings.sound)sound.start();
}
function action(name){
  if(textChat.isOpen){if(name==='pause')textChat.hide();return;}
  if(name==='radio'){if(radio){radio.isOpen?radio.hide():radio.show();}return;}
  if(name==='music'){if(radio){radio.togglePlayback();systemOptions.sync();toast(radio.playbackEnabled?'Music on':'Music off');}return;}
  if(lobby?.isOpen){if(name==='pause')lobby.hide();return;}
  if(radio?.isOpen){if(name==='pause')radio.hide();return;}
  if(name==='players'){matchPlayers?.show();return;}
  if(name==='players-close'){if(!matchPlayers?.interactive)matchPlayers?.hide();return;}
  if(name==='pause'&&matchPlayers?.isOpen){matchPlayers.hide();return;}
  if(!started){if(name==='pause')closeMenuPanel();return;}
  if(name==='pause'){if(!$('#match-result').classList.contains('hidden')){returnToMenu();return;}pause(!paused);return;}
  if(name==='help'){$('#controls').classList.toggle('open');return;}
  if(paused)return;
  if(name==='skip-replay'){if(network?.replay.inReplay){network.replay.skip();input.clear();network.releaseInput();}return;}
  if(name==='text-chat'||name==='team-text-chat'){textChat.show(name==='team-text-chat');return;}
  if(name==='chat'){quickChat.toggle();return;}
  if(gameMode==='online'&&/^chat[1-4]$/.test(name)){quickChat.choose(Number(name.slice(-1))-1);return;}
  if(name==='camera'){ballCam=!ballCam;$('#camera-label').textContent=ballCam?'BALL CAM':'CAR CAM';$('#camera-dot').style.background=ballCam?'':'#66766b';toast(ballCam?'Ball camera':'Car camera');return;}
  if(gameMode==='online')return;
  if(name==='reset'){reset();toast('Arena reset');return;}
  state=readState();const [x,y,z]=state,fx=state[3],fy=state[4];const length=Math.hypot(fx,fy)||1,dx=fx/length,dy=fy/length;
  if(name==='1'){
    sim._sim_ball(Math.max(-3300,Math.min(3300,x+dx*350)),Math.max(-4400,Math.min(4400,y+dy*350)),94,0,0,0);toast('Ball set in front');
  }else if(name==='2'){
    sim._sim_ball(Math.max(-3300,Math.min(3300,x+dx*320)),Math.max(-4400,Math.min(4400,y+dy*320)),110,0,0,1100);toast('Ball popped up');
  }else if(name==='3'){
    const bx=Math.max(-3200,Math.min(3200,x+dx*2200)),by=Math.max(-4200,Math.min(4200,y+dy*2200));
    const distance=Math.hypot(x-bx,y-by)||1;sim._sim_ball(bx,by,140,(x-bx)/distance*1250,(y-by)/distance*1250,450);toast('Incoming pass');
  }else if(name==='4'){
    sim._sim_car(Math.max(-3300,Math.min(3300,x)),Math.max(-4400,Math.min(4400,y)),17,Math.atan2(fy,fx),0,0,0);snapCamera=true;toast('Car recovered');
  }else return;
  goalDelay=0;scene.clearGoal();$('#goal-banner').classList.remove('show');state=readState();scene.setState(state,true);accumulator=0;
}
function start(){
  if(!sim||started)return;radio?.hide();started=true;paused=false;input.enabled=true;$('#welcome').classList.add('hidden');$('#hud').classList.add('visible');$('#pause-button').textContent='Ⅱ';
  document.body.classList.remove('menu-open');input.clear();input.padBlockedUntilNeutral=true;updateSettingsLabels();
  if(gameMode==='freeplay'){state=readState();scene.setState(state,true);scene.setMultiplayer(false);}
  scene.setFov(settings.fov);snapCamera=true;lastTime=performance.now();if(settings.sound)sound.start();
  input.requestMouseLock();radio?.startDefaultPlayback();
  if(gameMode==='freeplay')toast(input.config.mode==='mouse'?'Mouse steers · W/S drives · Space jumps':'W/S drives · A/D steers · Space jumps');
}
function configureControls(){pause(true);$('#controls').classList.remove('open');systemOptions.selectTab('controls');$('#control-mode').focus();}
function updateSettingsLabels(){
  $('#pause-title').textContent=started?'PAUSED':'SETTINGS';$('#resume-label').textContent=started?'RESUME':'BACK';
  const online=started&&gameMode==='online';
  $('#reset-button').hidden=!started||online;$('#return-menu').hidden=!started;$('#return-menu').textContent=online?'Leave match':'Main menu';
  $('#open-online').hidden=online&&network?.status!=='ended'&&network?.status!=='error';
  $('#open-online').disabled=!network;
  $('#unlimited').disabled=online;$('#time-scale').disabled=online;
  $('#settings-note').textContent=online?'The match continues while this menu is open.':started?'Esc to resume · H for controls':'Esc to return';
  systemOptions.sync();
}
function closeMenuPanel(){
  if(textChat.isOpen){textChat.hide();return;}
  if(radio?.isOpen){radio.hide();return;}
  if(matchPlayers?.isOpen){matchPlayers.hide();return;}
  if(lobby?.isOpen){lobby.hide();return;}
  if(!$('#match-result').classList.contains('hidden')){returnToMenu();return;}
  if(!$('#matchmaking').classList.contains('hidden')){cancelMatchmaking();return;}
  if(!$('#credits').classList.contains('hidden')){$('#credits').classList.add('hidden');$('#menu-credits').focus();return;}
  if(!$('#pause').classList.contains('hidden'))pause(false);
}
function returnToMenu(){
  scene?.setReplay(false);$('#goal-replay').hidden=true;
  playersResume=false;matchPlayers?.setEnabled(false);
  systemOptions.cancelCapture();controlSettings.setActive(false);systemOptions.setEnginePreview(false);systemOptions.setExhaustPreview(false);
  lobbyResume=false;lobby?.hide();radioResume=false;radio?.hide();
  network?.disconnect();onlineStarting=false;gameMode='freeplay';scene?.setMultiplayer(false);scene?.clearGoal();
  textChat.setEnabled(false);quickChat.setEnabled(false);input.matchActive=false;matchAppearance.end();uiGamepad.closeOverlays();
  lobby?.updateQueue();
  clearTimeout(goalTimeout);$('#goal-banner').classList.remove('show');$('#matchmaking').classList.add('hidden');$('#match-result').classList.add('hidden');$('#match-countdown').hidden=true;
  $('#match-score').hidden=true;$('#match-status').hidden=true;document.querySelector('.session').hidden=false;document.querySelector('.practice-tools').hidden=false;document.querySelector('.goal-count').hidden=false;
  document.querySelector('.brand small').textContent='FREEPLAY · STANDARD ARENA';document.body.classList.remove('team-orange');
  started=false;paused=false;input.enabled=false;input.clear();accumulator=0;
  input.releaseMouseLock();
  $('#hud').classList.remove('visible');$('#pause').classList.add('hidden');$('#welcome').classList.remove('hidden');
  document.body.classList.add('menu-open');consoleMenu.select(0,true);
}
function cancelMatchmaking(){
  if(!['connecting','queued','error'].includes(network?.status))return;
  network.disconnect();onlineStarting=false;lobby?.updateQueue();toast('Match search cancelled');
}
function findMatch(){if(network)lobby.open();}
function setWaitingPractice(practice){
  if(practice){lobby.hide();if(!started)start();else pause(false);}
  else{
    started=false;paused=false;input.enabled=false;input.clear();input.releaseMouseLock();accumulator=0;
    $('#hud').classList.remove('visible');$('#pause').classList.add('hidden');$('#welcome').classList.remove('hidden');document.body.classList.add('menu-open');consoleMenu.dirty=true;
  }
  if(network.queueOptions)network.queueOptions.practice=practice;lobby.updateQueue();
}
function beginSearch(options){
  scene.setReplay(false);$('#goal-replay').hidden=true;
  playersResume=false;matchPlayers?.setEnabled(false);
  textChat.setEnabled(false);quickChat.setEnabled(false);input.matchActive=false;matchAppearance.end();
  gameMode='freeplay';onlineStarting=false;clearTimeout(goalTimeout);goalDelay=0;
  $('#match-result').classList.add('hidden');$('#matchmaking').classList.add('hidden');$('#goal-banner').classList.remove('show');
  $('#match-score').hidden=true;$('#match-status').hidden=true;$('#match-countdown').hidden=true;
  document.querySelector('.session').hidden=false;document.querySelector('.practice-tools').hidden=false;document.querySelector('.goal-count').hidden=false;
  document.querySelector('.brand small').textContent='FREEPLAY · STANDARD ARENA';document.body.classList.remove('team-orange');
  scene.clearGoal();scene.setMultiplayer(false);state=readState();scene.setState(state,true);snapCamera=true;accumulator=0;
  setWaitingPractice(!!options.practice);
  network.connect(options);lobby.updateQueue();if(!options.practice)lobby.open();
}
function showMatchResult(event){
  scene.setReplay(false);$('#goal-replay').hidden=true;
  playersResume=false;matchPlayers?.hide();
  textChat.setEnabled(false);quickChat.setEnabled(false);input.matchActive=false;uiGamepad.closeOverlays();
  radioResume=false;radio?.hide();
  onlineStarting=false;input.enabled=false;network.releaseInput();$('#matchmaking').classList.add('hidden');$('#pause').classList.add('hidden');
  if(controlSettings.isOpen)controlSettings.close();clearTimeout(goalTimeout);$('#goal-banner').classList.remove('show');$('#match-countdown').hidden=true;
  const won=event.winner===network.team,scores=event.scores||network.latest?.scores||[0,0];
  $('#match-result-title').textContent=event.connectionLost?'CONNECTION LOST':won?'VICTORY':'DEFEAT';$('#match-result-score').textContent=`${scores[0]} — ${scores[1]}`;
  $('#match-result-detail').textContent=event.connectionLost?(event.message||'The match connection was interrupted.'):event.reason==='opponent_left'?'Your opponent left the match.':event.reason==='overtime'?'Decided in sudden-death overtime.':'Final score.';
  $('#match-result').classList.remove('hidden');$('#match-again').focus();
}
function installMultiplayer(){
  network=new Multiplayer(state,new ClientPrediction(sim));
  matchPlayers=new MatchPlayers(network,()=>({fps:Number($('#fps').textContent)||0,target:graphics.config.frameLimit}),
    ()=>{playersResume=started&&!paused;if(started)pause(true,false);},
    ()=>{if(playersResume&&started)pause(false);playersResume=false;}
  );
  lobby=new OnlineLobby({network,onQueue:beginSearch,onCancel:cancelMatchmaking,onPractice:()=>{setWaitingPractice(!started);if(!started)lobby.open();},
    onOpen:()=>{lobbyResume=started&&!paused;if(started)pause(true,false);input.clear();},
    onClose:()=>{if(started&&gameMode==='freeplay')pause(!lobbyResume);lobbyResume=false;input.clear();}
  });
  network.addEventListener('matched',()=>{onlineStarting=true;toast('Match found · '+network.mode);});
  network.addEventListener('snapshot',event=>{
    if(event.detail.phase===0&&scene.goalScored)scene.clearGoal();
    if(event.detail.snapCamera)snapCamera=true;
    if(onlineStarting){
      lobbyResume=false;lobby.hide();radioResume=false;radio?.hide();
      onlineStarting=false;gameMode='online';state=event.detail.state;scene.setState(state,true);scene.setMultiplayer(true,network.team,network.roster,network.playerIndex);
      matchAppearance.start(network.environment);quickChat.setEnabled(true);textChat.setEnabled(true);input.matchActive=true;uiGamepad.closeOverlays();
      if(!started)start();else pause(false);
      accumulator=0;snapCamera=true;scene.clearGoal();$('#goal-banner').classList.remove('show');$('#match-result').classList.add('hidden');
      $('#matchmaking').classList.add('hidden');$('#match-score').hidden=false;$('#match-status').hidden=false;
      document.querySelector('.session').hidden=true;document.querySelector('.practice-tools').hidden=true;document.querySelector('.goal-count').hidden=true;
      document.querySelector('.brand small').textContent=network.mode.toUpperCase()+' · STANDARD ARENA';$('#match-team').textContent=network.team===0?'BLUE TEAM':'ORANGE TEAM';document.body.classList.toggle('team-orange',network.team===1);
    }
  });
  network.addEventListener('goal',event=>{
    scene.celebrateGoal(event.detail.position||network.latest.state.slice(20,23),event.detail.team);
    $('#goal-label').textContent=event.detail.team===0?'BLUE SCORES':'ORANGE SCORES';$('#goal-speed').textContent=`${Math.round(event.detail.speed)} KM/H`;
    $('#goal-banner').classList.add('show');if(settings.sound)sound.goal(event.detail.team!==network.team);
    clearTimeout(goalTimeout);goalTimeout=setTimeout(()=>$('#goal-banner').classList.remove('show'),1600);
  });
  network.addEventListener('overtime',()=>toast('Overtime · Next goal wins'));
  network.addEventListener('demolition',event=>{
    const position=event.detail.position;
    scene.demolitions.trigger(position);
    if(settings.sound)sound.demolition(Math.hypot(state[0]-position[0],state[1]-position[1],state[2]-position[2]));
  });
  network.addEventListener('boost-pickup',event=>{
    if(event.detail.playerIndex===network.playerIndex&&settings.sound)sound.boostPickup(event.detail.big);
  });
  network.addEventListener('chat',event=>quickChat.receive(event.detail));network.addEventListener('notice',event=>toast(event.detail.message));
  network.addEventListener('ended',event=>showMatchResult(event.detail));
  network.addEventListener('error',event=>{
    if(started&&gameMode==='online'){showMatchResult({connectionLost:true,message:event.detail.message});return;}
    onlineStarting=false;lobby.updateQueue();lobby.open(event.detail.message||'Could not connect to matchmaking.');
  });
  const invite=new URLSearchParams(location.search).get('room');
  if(invite)lobby.showInvite(invite);
}
$('#matchmaking-cancel').addEventListener('click',cancelMatchmaking);$('#matchmaking-retry').addEventListener('click',findMatch);
$('#match-again').addEventListener('click',findMatch);$('#match-exit').addEventListener('click',returnToMenu);
$('#replay-skip').addEventListener('click',()=>{network?.replay.skip();input.clear();network?.releaseInput();});
controlSettings.onOpen=configureControls;
controlSettings.onClose=()=>{systemOptions.selectTab('gameplay');$('#settings-controls-tab').focus();};
$('#help-configure').addEventListener('click',configureControls);
function updateControlLabels(){
  const c=input.config,mouse=c.mode==='mouse';document.body.classList.toggle('mouse-pilot',mouse);
  $('#mouse-help').hidden=!mouse;$('#steering-hud').hidden=!mouse;$('#mouse-neutral').hidden=!mouse;
  $('#welcome-steering').textContent=mouse?'MOUSE PILOT':c.mode==='gamepad'?'GAMEPAD':'KEYBOARD';
  const list=$('#help-bindings');list.replaceChildren();
  for(const [label,actions] of [['Drive',['forward','reverse']],['Steer / yaw',['left','right']],['Pitch',['pitchForward','pitchBack']],['Jump / flip',['jump']],['Boost',['boost']],['Powerslide / air roll',['slide']],['Air roll',['rollLeft','rollRight']],['Ball camera',['camera']],['Look behind',['rear']],['Reset arena',['reset']]]){
    const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;
    if(mouse&&label==='Steer / yaw')dd.textContent='Move mouse';
    else for(const name of actions){
      const bindings=c.mode==='gamepad'?[c.pad[name]]:mouse&&c.mouseButtons[name].some(Boolean)?c.mouseButtons[name]:c.keys[name];
      for(const binding of bindings.slice(0,actions.length>1?1:2)){if(!binding)continue;const kbd=document.createElement('kbd');kbd.textContent=c.mode==='gamepad'?padLabel(binding):keyLabel(binding);dd.append(kbd);}
    }
    list.append(dt,dd);
  }
  document.querySelector('.controller-note').textContent=`Controller · ${padLabel(c.pad.jump)} jump · ${padLabel(c.pad.boost)} boost`;
  for(const [tool,name] of [['1','front'],['2','pop'],['3','pass'],['4','recover']])document.querySelector(`[data-tool="${tool}"] kbd`).textContent=keyLabel(c.keys[name][0]);
  $('#camera-button kbd').textContent=keyLabel(c.keys.camera[0]);
}
$('#pause-button').addEventListener('click',()=>pause(!paused));$('#resume').addEventListener('click',()=>pause(false));
$('#return-menu').addEventListener('click',returnToMenu);
$('#open-online').addEventListener('click',findMatch);
$('#menu-credits').addEventListener('click',()=>{$('#credits').classList.remove('hidden');$('#credits-back').focus();});
$('#credits-back').addEventListener('click',closeMenuPanel);
$('#reset-button').addEventListener('click',()=>{reset();pause(false);toast('Arena reset');});
$('#help-button').addEventListener('click',()=>$('#controls').classList.toggle('open'));$('#close-help').addEventListener('click',()=>$('#controls').classList.remove('open'));
$('#camera-button').addEventListener('click',()=>action('camera'));
for(const button of document.querySelectorAll('[data-tool]'))button.addEventListener('click',()=>action(button.dataset.tool));
for(const [key,selector] of [['unlimited','#unlimited'],['sound','#sound']]){
  $(selector).checked=!!settings[key];$(selector).addEventListener('change',event=>{settings[key]=event.target.checked;saveSettings();if(key==='sound'){sound.setEnabled(settings.sound);if(settings.sound)sound.start();}});
}
$('#fov').value=settings.fov;$('#fov-value').value=`${settings.fov}°`;
$('#fov').addEventListener('input',event=>{settings.fov=Number(event.target.value);$('#fov-value').value=`${settings.fov}°`;scene?.setFov(settings.fov);saveSettings();});
const cameraOptions=$('#fov').closest('.settings-option-group');
for(const {key,label,min,max,step} of CAMERA_FIELDS){
  const row=document.createElement('label');
  row.className='setting-row';
  const slider=document.createElement('input');
  slider.type='range';slider.min=min;slider.max=max;slider.step=step;slider.value=settings.camera[key];
  const value=document.createElement('output');
  const unit=key==='angle'?'°':key==='transition'?'×':'';
  value.value=settings.camera[key]+unit;
  row.append(label,value,slider);
  cameraOptions.append(row);
  slider.addEventListener('input',()=>{
    settings.camera[key]=Number(slider.value);
    value.value=settings.camera[key]+unit;
    scene?.setCameraSettings(settings.camera);
    saveSettings();
  });
}
$('#time-scale').value=settings.timeScale;$('#time-scale').addEventListener('change',e=>{settings.timeScale=Number(e.target.value);saveSettings();});
window.addEventListener('blur',()=>network?.releaseInput());
document.addEventListener('visibilitychange',()=>{if(document.hidden)network?.releaseInput();});

function updateHUD(now){
  if(now-lastHud<50)return;lastHud=now;
  matchPlayers?.update(now);
  const speed=Math.hypot(state[12],state[13],state[14]);$('#speed').textContent=Math.round(speed*.036);
  document.querySelector('.boost-block').classList.toggle('is-boosting',!!state[19]);
  const unlimited=gameMode==='freeplay'&&settings.unlimited,boost=unlimited?100:Math.max(0,Math.ceil(state[15]));$('#boost').textContent=boost;
  $('#boost-ring').style.strokeDasharray=`${boost/100*231} 308`;$('#infinity').style.display=unlimited?'':'none';
  $('#car-status').textContent=state[41]?'DEMOLISHED · RESPAWNING':state[16]?'ON GROUND':state[17]?'AIRBORNE · FLIP READY':'AIRBORNE';
  $('#session-time').textContent=`${String(Math.floor(elapsed/60)).padStart(2,'0')}:${String(Math.floor(elapsed%60)).padStart(2,'0')}`;
  if(gameMode==='online'&&network?.latest){
    const latest=network.latest,seconds=Math.max(0,Math.ceil(latest.remaining));
    $('#score-blue').textContent=latest.scores[0];$('#score-orange').textContent=latest.scores[1];
    $('#match-clock').textContent=latest.overtime?'OT':`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
    const player=network.health?.players.find(player=>player.index===network.playerIndex);
    $('#match-latency').textContent=`${Math.round(player?.ping??network.latency)} MS`;
    const countdown=network.status!=='ended'&&latest.phase===0;
    $('#match-countdown').hidden=!countdown;if(countdown)$('#match-countdown').textContent=Math.max(1,Math.ceil(latest.phaseLeft/120));
  }
}
function frame(now){
  requestAnimationFrame(frame);const wallDt=Math.max(0,(now-lastTime)/1000),dt=Math.min(wallDt,.1);lastTime=now;
  const panel=uiGamepad.topPanel();input.menuActive=!!panel;
  systemOptions.update(panel,now);
  const panelConsumed=uiGamepad.update(panel,input.capture,()=>{if(started&&panel?.id==='pause')pause(false);else closeMenuPanel();},dt);
  if(panelConsumed){if(panel)input.padBlockedUntilNeutral=true;else input.skipPadCommands=true;}
  consoleMenu?.pollGamepad(panelConsumed);if(!started)consoleMenu?.updateLayout(dt);
  // Poll controllers even when paused, so the menu button can resume play.
  const controls=started?input.read():emptyControls;
  const mouseLocked=document.pointerLockElement===$('#arena');
  const showMouse=started&&!paused&&input.config.mode==='mouse'&&(mouseLocked||input.mouseAim.visible)&&input.lastDevice!=='gamepad';
  $('#mouse-aim').style.display=showMouse?'block':'none';
  if(showMouse){$('#mouse-aim').style.left=`${innerWidth/2+controls.mouseSteer*90}px`;$('#mouse-aim').style.top=`${innerHeight/2-controls.mousePitch*90}px`;}
  $('#mouse-neutral').style.opacity=showMouse?'.45':'0';
  $('#steering-dot').style.transform=`translateX(${(controls.mouseSteer||0)*64}px)`;
  $('#input-mode-label').textContent=input.lastDevice==='gamepad'?'CONTROLLER':'MOUSE PILOT';
  $('#steering-tip').textContent=input.lastDevice==='gamepad'?'ANALOG CONTROL':mouseLocked?'ESC TO RELEASE MOUSE':'CLICK ARENA TO CAPTURE MOUSE';
  let renderAlpha=paused?1:accumulator*120;
  if(started&&gameMode==='online'){
    network.setControls(!paused&&input.enabled?controls:emptyControls);
    const sample=network.sample(now,dt);
    const replay=network.replay;
    if(scene.replaying!==replay.playing){scene.setReplay(replay.playing);snapCamera=true;}
    $('#goal-replay').hidden=!replay.inReplay;
    if(replay.inReplay){
      $('#goal-replay strong').textContent=replay.playing?'GOAL REPLAY':'NEXT KICKOFF';
      $('#replay-detail').textContent=replay.playing?(replay.goal.team===0?'Blue':'Orange')+' goal · '+Math.max(0,(replay.goal.ticks*(1-replay.progress)/120)).toFixed(1)+'s':'Waiting for kickoff…';
      $('#replay-progress').value=replay.progress;$('#replay-progress').hidden=!replay.playing;$('#replay-skip').hidden=!replay.playing;
      $('#replay-skip').textContent='Skip · '+(input.lastDevice==='gamepad'?padLabel(input.config.pad.skipReplay):keyLabel(input.config.keys.skipReplay[0]));
      $('#goal-banner').classList.remove('show');
    }
    if(sample){scene.setNetworkState(sample.a.state,sample.b.state,sample.a.opponent,sample.b.opponent,sample.a.others,sample.b.others);state=replay.playing?sample.b.state:network.latest.state;renderAlpha=sample.alpha;}
    if(replay.playing&&replay.progress>=.985&&!scene.goalScored)scene.celebrateGoal(replay.goal.position||state.subarray(20,23),replay.goal.team);
    updateHUD(now);
  }else if(sim&&started&&!paused){
    accumulator+=dt*settings.timeScale;
    const ticks=Math.min(12,Math.floor(accumulator*120));
    if(ticks>0){
      const c=controls;
      if(ticks>1){sim._sim_step(c.throttle,c.steer,c.pitch,c.yaw,c.roll,c.jump,c.boost,c.slide,ticks-1,+!!settings.unlimited);state=readState();scene.setState(state);}
      sim._sim_step(c.throttle,c.steer,c.pitch,c.yaw,c.roll,c.jump,c.boost,c.slide,1,+!!settings.unlimited);
      state=readState();scene.setState(state);accumulator-=ticks/120;elapsed+=ticks/120;
      if(state[37]>lastHit)lastHit=state[37];
      if(state[35]&&!goalDelay){
        goalDelay=2;const ownGoal=state[21]<0;if(!ownGoal){goals++;$('#goals').textContent=goals;}
        scene.celebrateGoal(state.slice(20,23),ownGoal?1:0);
        $('#goal-label').textContent=ownGoal?'OTHER END NEXT TIME':'NICE SHOT';
        $('#goal-speed').textContent=`${Math.round(Math.hypot(state[32],state[33],state[34])*.036)} KM/H`;
        $('#goal-banner').classList.add('show');if(settings.sound)sound.goal(ownGoal);
      }
      if(goalDelay){goalDelay-=ticks/120;if(goalDelay<=0)reset(true);}
      if(!Number.isFinite(state[0])||Math.abs(state[0])>4500||Math.abs(state[1])>6500||state[2]<-250){reset();toast('Car returned to the field');}
    }
    renderAlpha=accumulator*120;
    updateHUD(now);
  }
  if(sim)sound.update(state,controls,started&&!paused&&!network?.replay.inReplay&&settings.sound);
  if(sim&&gameMode==='freeplay')sound.practicePickups(state,started&&!paused&&settings.sound);
  const previewingExhaust=!!scene?.carVisual?.exhaust?.previewing;
  const limit=(started&&!paused)||previewingExhaust?graphics.config.frameLimit:30;
  if(lastFrameLimit!==limit){renderDeadline=now;lastFrameLimit=limit;}
  const due=!limit||now>=renderDeadline-0.5;let rendered=false;
  if(scene&&due&&(started||previewingExhaust||(graphics.config.menuAnimation&&!consoleMenu?.reducedMotion)||consoleMenu?.dirty)){
    const renderDt=Math.min((now-lastRenderAt)/1000,.1);lastRenderAt=now;fpsFrames++;rendered=true;
    // Keep the frame-limit phase across refreshes (e.g. 60 FPS on a 144 Hz monitor).
    if(limit){const interval=1000/limit;renderDeadline+=Math.max(1,Math.floor((now-renderDeadline+0.5)/interval)+1)*interval;}
    if(started||previewingExhaust){
      scene.render(renderDt,renderAlpha,{started:true,ballCam,rear:controls.rear,lookX:controls.lookX,lookY:controls.lookY,snap:snapCamera,time:now/1000,replayTeam:network?.replay.goal?.team??0});
      snapCamera=false;
    }
    else consoleMenu?.render(renderDt,graphics.config.menuAnimation);
  }
  performanceCoach.observe(now,wallDt*1000,rendered,started&&!paused);
  fpsTime+=wallDt;if(fpsTime>1){const idle=!started&&!previewingExhaust&&(!graphics.config.menuAnimation||consoleMenu?.reducedMotion);$('#fps').textContent=Math.round(fpsFrames/fpsTime);$('#fps-label').textContent=idle?'FPS · STATIC':'FPS';fpsFrames=0;fpsTime=0;}
}
async function boot(){
  try{
    const styles=getComputedStyle(document.documentElement);
    if(['--nitro-base-ready','--nitro-menu-ready','--nitro-match-ready','--nitro-text-ready'].some(name=>styles.getPropertyValue(name).trim()!=='1'))throw new Error('A game stylesheet could not load. Reload to try again.');
    scene=new GameScene($('#arena'),graphics.config);
    scene.setCameraSettings(settings.camera);
    consoleMenu=new ConsoleMenu(scene.renderer,{
      activate:choice=>{if(settings.sound)sound.ui('confirm');if(choice==='play'){gameMode='freeplay';start();}else if(choice==='match')findMatch();else if(choice==='controls')configureControls();else if(choice==='settings')pause(true);},
      back:closeMenuPanel,panelOpen:()=>!!uiGamepad.topPanel(),capturing:()=>input.capture||input.background,navigate:()=>{if(settings.sound)sound.ui('move');},onGamepad:()=>uiGamepad.setMode('gamepad'),
    });
    requestAnimationFrame(frame);
    const moduleUrl=new URL('/physics/rocketsim.js',window.location.href).href;
    const [factory]=await Promise.all([
      import(/* @vite-ignore */ moduleUrl),scene.loadArena(),scene.loadCar(),
      Promise.all(['700 24px Orbitron','400 16px "Share Tech Mono"'].map(font=>document.fonts?.load(font).catch(()=>{}))),
    ]);
    sim=await factory.default({locateFile:file=>`/physics/${file}`,print:()=>{},printErr:message=>console.error(message)});
    sim._sim_init();state=readState();scene.setState(state,true);await scene.prepare();
    installMultiplayer();$('#start').disabled=false;$('#menu-match').disabled=false;$('#load-label').textContent='READY';
    consoleMenu.render(0,graphics.config.menuAnimation);document.body.classList.remove('booting');document.body.removeAttribute('aria-busy');$('#startup-screen')?.remove();
    // A small development-only inspection surface for physics and browser tests.
    if(import.meta.env.DEV)window.__freeplay={get sim(){return sim;},state:()=>Array.from(gameMode==='online'&&started?state:readState()),get started(){return started;},get paused(){return paused;},get gameMode(){return gameMode;},get radio(){return radio;},action,reset,settings,scene,input,controlSettings,consoleMenu,uiGamepad,sound,graphics,network,systemOptions};
  }catch(error){
    console.error(error);$('#load-label').textContent='COULD NOT START';$('#load-detail').textContent=`${error.message} Try a current browser with WebGL and WebAssembly enabled.`;
    window.__nitroStartupError?.(error.message);
  }
}
for(const type of ['pointerdown','keydown'])window.addEventListener(type,()=>{if(settings.sound)sound.start();},{once:true,capture:true});
boot();
async function installRadio(){
  if(!RADIO_ENABLED)return;
  const {RadioWidget}=await import('./radio.js');
  radio=new RadioWidget({
    onOpen:()=>{controlSettings.cancelCapture();radioResume=started&&!paused;if(radioResume)pause(true,false);input.clear();},
    onClose:()=>{if(radioResume&&started)pause(false);radioResume=false;input.clear();},
  });
  systemOptions.sync();
}
installRadio().catch(error=>console.error('Music widget could not load:',error));
