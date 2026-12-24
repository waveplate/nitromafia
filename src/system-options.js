import './system-options.css';
import {ENGINE_FIELDS,ENGINE_DEFAULTS,loadEngineConfig,engineValue,setEngineValue,sanitizeEngineConfig} from './engine-config.js';
import {EXHAUST_FIELDS,EXHAUST_DEFAULTS,loadExhaustConfig,setExhaustValue,sanitizeExhaustConfig} from './exhaust-config.js';

const $=selector=>document.querySelector(selector);
export class SystemOptions{
  constructor({input,controlSettings,music,onEngineChange,engineAudio,onExhaustChange,exhaustRef,sceneRef,onExhaustPreviewChange}){
    this.input=input;this.controlSettings=controlSettings;this.activeTab='gameplay';this.music=music;this.onEngineChange=onEngineChange;this.engineAudio=engineAudio;
    this.onExhaustChange=onExhaustChange;this.exhaustRef=exhaustRef;this.sceneRef=sceneRef;this.onExhaustPreviewChange=onExhaustPreviewChange;
    this.engine=loadEngineConfig();this.engineFields=[];
    this.exhaust=loadExhaustConfig();this.exhaustFields=[];
    this.card=$('#pause .settings-card');
    const musicButton=document.createElement('button');musicButton.id='music-open';musicButton.type='button';musicButton.className='secondary';musicButton.textContent='Open music player';musicButton.onclick=()=>this.music()?.show();$('#music-setting').after(musicButton);
    const hint=document.createElement('p');hint.className='ui-navigation-hint';hint.textContent='LB / RB or [ / ]: tabs · D-pad / arrows: move · A / Enter: select · B / Esc: back · R3: music';$('.settings-actions').append(hint);
    document.querySelector('.exhaust-orbit-hint').textContent='Drag / right stick: rotate · Scroll / triggers: zoom · Alt + arrows / Page Up/Down';

    for(const tab of document.querySelectorAll('[data-settings-tab]'))tab.addEventListener('click',()=>this.selectTab(tab.dataset.settingsTab));

    for(const [key,label,min,max,step,unit] of ENGINE_FIELDS){
      const row=document.createElement('label');row.className='setting-row engine-setting';
      const title=document.createElement('span');title.textContent=label;const value=document.createElement('output'),slider=document.createElement('input');slider.type='range';slider.min=min;slider.max=max;slider.step=step;slider.id=`engine-${key.replace('.','-')}`;
      row.append(title,value,slider);$('#engine-controls').append(row);this.engineFields.push({key,value,slider,step,unit});
      slider.addEventListener('input',()=>{setEngineValue(this.engine,key,Number(slider.value));this.saveEngine();this.syncEngine();});
    }

    const exhaustControls = $('#exhaust-controls');
    if (exhaustControls) {
      const qualityRow = document.createElement('label');
      qualityRow.className = 'setting-row';
      qualityRow.innerHTML = 'Exhaust quality<select id="exhaust-quality"><option value="automatic">Automatic</option><option value="full">Full detail</option><option value="simple">Simple jets</option></select>';
      exhaustControls.before(qualityRow);
      const hint = document.createElement('p');
      hint.className = 'exhaust-quality-hint';
      hint.textContent = 'Automatic uses the limits below. Lower the fade distance or raise screen coverage to keep full detail longer.';
      qualityRow.after(hint);
      $('#exhaust-quality').onchange = event => {
        this.exhaust.quality = event.target.value;
        this.saveExhaust();
        this.syncExhaust();
      };
      for(const [key,label,min,max,step] of EXHAUST_FIELDS){
        const row=document.createElement('label');row.className='setting-row engine-setting';
        const title=document.createElement('span');title.textContent=label;
        const value=document.createElement('output');
        const slider=document.createElement('input');slider.type='range';slider.min=min;slider.max=max;slider.step=step;slider.id=`exhaust-${key}`;
        row.append(title,value,slider);exhaustControls.append(row);this.exhaustFields.push({key,value,slider,step});
        slider.addEventListener('input',()=>{setExhaustValue(this.exhaust,key,Number(slider.value));this.saveExhaust();this.syncExhaust();});
      }
    }

    $('#engine-defaults').addEventListener('click',()=>{this.engine=sanitizeEngineConfig(ENGINE_DEFAULTS);this.saveEngine();this.syncEngine();});
    $('#engine-preview').addEventListener('click',()=>this.setEnginePreview(!this.previewing));

    $('#exhaust-defaults')?.addEventListener('click',()=>{this.exhaust=sanitizeExhaustConfig(EXHAUST_DEFAULTS);this.saveExhaust();this.syncExhaust();});
    $('#exhaust-preview')?.addEventListener('click',()=>this.setExhaustPreview(!this.previewingExhaust));

    $('#music-enabled').addEventListener('change',event=>{const radio=this.music();if(radio){if(event.target.checked)radio.startListening();else radio.stopListening();}});
    window.addEventListener('resize',()=>this.layout());
    window.addEventListener('blur',()=>{this.setEnginePreview(false);this.setExhaustPreview(false);});
    document.addEventListener('visibilitychange',()=>{if(document.hidden){this.setEnginePreview(false);this.setExhaustPreview(false);}});
    this.syncEngine();this.syncExhaust();this.sync();
  }
  sync(){const radio=this.music();$('#music-setting').hidden=!radio;$('#music-open').hidden=!radio;$('#music-enabled').checked=radio?.playbackEnabled??true;this.controlSettings.setActive(this.activeTab==='controls'&&!$('#pause').classList.contains('hidden'));this.layout();}
  selectTab(name){
    this.activeTab=name;this.card.dataset.tab=name;
    for(const tab of document.querySelectorAll('[data-settings-tab]'))tab.setAttribute('aria-selected',String(tab.dataset.settingsTab===name));
    for(const panel of document.querySelectorAll('[data-settings-panel]'))panel.hidden=panel.dataset.settingsPanel!==name;
    this.controlSettings.setActive(name==='controls'&&!$('#pause').classList.contains('hidden'));
    if(name!=='engine')this.setEnginePreview(false);if(name!=='exhaust')this.setExhaustPreview(false);this.layout();
  }
  layout(){
    if($('#pause').classList.contains('hidden'))return;
    if(this.previewingExhaust&&innerWidth>=1100){
      this.card.style.width='520px';this.card.style.setProperty('--settings-columns',2);return;
    }
    const isNarrow=innerWidth<750;
    const width=isNarrow?Math.min(560,innerWidth-32):Math.min(960,innerWidth-40);
    const columns=isNarrow?1:2;
    this.card.style.width=`${width}px`;
    this.card.style.setProperty('--settings-columns',columns);
  }
  setEnginePreview(enabled){
    this.previewing=!!enabled;this.engineAudio.previewEngine(enabled);$('#engine-preview').setAttribute('aria-pressed',String(this.previewing));$('#engine-preview').textContent=this.previewing?'Stop rev sweep':'Start rev sweep';$('#engine-preview-rpm').hidden=!this.previewing;
  }
  setExhaustPreview(enabled){
    this.previewingExhaust=!!enabled;
    const exhaust=this.exhaustRef?.();
    if(exhaust)exhaust.preview(this.previewingExhaust);
    if(this.previewingExhaust)exhaust?.configure(this.exhaust);
    const scene=this.sceneRef?.();
    document.querySelector('#exhaust-preview-viewport').hidden=!this.previewingExhaust;
    const btn=$('#exhaust-preview');
    if(btn){
      btn.setAttribute('aria-pressed',String(this.previewingExhaust));
      btn.textContent=this.previewingExhaust?'Stop boost preview':'Preview boost jet';
    }
    document.body.classList.toggle('exhaust-preview-active',this.previewingExhaust);
    scene?.setExhaustPreview?.(this.previewingExhaust);
    this.onExhaustPreviewChange?.(this.previewingExhaust);
    this.layout();
  }
  update(panel,now){
    if(panel?.id!=='pause'||document.hidden){
      if(this.previewing)this.setEnginePreview(false);
      if(this.previewingExhaust)this.setExhaustPreview(false);
      return;
    }
    if($('#settings-engine').hidden&&this.previewing)this.setEnginePreview(false);
    if($('#settings-exhaust')?.hidden&&this.previewingExhaust)this.setExhaustPreview(false);
    if(!this.previewing)return;
    if(now-(this.lastPreviewLabel||0)<100)return;this.lastPreviewLabel=now;
    const engine=this.engineAudio.generatedEngine;$('#engine-preview-rpm').textContent=engine?.ready?`${Math.round(engine.rpm||850).toLocaleString()} RPM`:engine?.error?'Engine unavailable':'Loading engine…';
  }
  cancelCapture(){this.controlSettings.cancelCapture();}
  syncEngine(){for(const {key,value,slider,step,unit} of this.engineFields){const number=engineValue(this.engine,key);slider.value=number;value.value=unit==='percent'?`${Math.round(number*100)}%`:unit==='samples'?`${number} samples`:String(Number(number.toFixed(step<.01?3:2)));}}
  saveEngine(){try{localStorage.setItem('nitromafia-engine',JSON.stringify(this.engine));}catch{}clearTimeout(this.engineTimer);this.engineTimer=setTimeout(()=>this.onEngineChange(this.engine),80);}
  syncExhaust(){
    $('#exhaust-quality').value=this.exhaust.quality;
    for(const {key,value,slider,step} of this.exhaustFields){
      const number=this.exhaust[key];slider.value=number;value.value=String(Number(number.toFixed(step<.01?3:2)));
      if(['nearDistance','screenCoverage'].includes(key))slider.disabled=this.exhaust.quality!=='automatic';
    }
  }
  saveExhaust(){try{localStorage.setItem('nitromafia-exhaust',JSON.stringify(this.exhaust));}catch{}this.onExhaustChange?.(this.exhaust);}
}
