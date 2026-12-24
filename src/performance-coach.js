import './game-shell.css';
export class PerformanceCoach{
  constructor(graphics,openSettings){
    this.graphics=graphics;this.openSettings=openSettings;this.fastPeriod=1000/60;this.periods=[];this.frames=0;this.windowAt=0;this.bad=0;this.cooldown=0;this.enabled=false;this.level=0;
    try{this.enabled=localStorage.getItem('nitromafia-auto-performance')==='true';}catch{}
    this.panel=document.createElement('aside');this.panel.id='performance-advice';this.panel.hidden=true;this.panel.setAttribute('role','status');this.panel.innerHTML='<strong>Frame rate is dropping</strong><p></p><div><button data-performance="auto">Auto adjust · F8 / LB + View</button><button data-performance="settings">Graphics settings</button><button data-performance="dismiss" aria-label="Dismiss performance advice">×</button></div>';
    document.body.append(this.panel);
    this.panel.querySelector('[data-performance=auto]').onclick=()=>{this.enabled=true;this.original={...this.graphics.config};this.level=0;try{localStorage.setItem('nitromafia-auto-performance','true');}catch{}this.panel.hidden=true;this.cooldown=performance.now()+5000;this.adjust();};
    window.addEventListener('keydown',event=>{if(event.code==='F8'&&!event.repeat&&!this.panel.hidden&&!/INPUT|SELECT|TEXTAREA/.test(event.target.tagName)){event.preventDefault();event.stopImmediatePropagation();this.panel.querySelector('[data-performance=auto]').click();}},true);
    this.panel.querySelector('[data-performance=settings]').onclick=()=>{this.panel.hidden=true;this.cooldown=performance.now()+60000;this.openSettings();};
    this.panel.querySelector('[data-performance=dismiss]').onclick=()=>{this.panel.hidden=true;this.cooldown=performance.now()+120000;};
    const row=document.createElement('label');row.className='setting-row';row.innerHTML='Automatic performance<input id="auto-performance" type="checkbox"><span class="switch"></span>';document.querySelector('#settings-graphics .settings-option-group').append(row);
    this.checkbox=row.querySelector('input');this.checkbox.checked=this.enabled;this.checkbox.onchange=()=>{this.enabled=this.checkbox.checked;try{localStorage.setItem('nitromafia-auto-performance',String(this.enabled));}catch{}this.bad=0;this.panel.hidden=true;};
  }
  adjust(){
    const c=this.graphics.config;this.checkbox.checked=this.enabled;
    if(c.antialias!=='off')c.antialias='off';
    else if(c.renderScale>.65)c.renderScale=Math.max(.65,Math.round((c.renderScale-.1)*100)/100);
    else if(c.effects)c.effects=false;
    else if(c.reflections)c.reflections=false;
    else if(c.carLighting!=='simple')c.carLighting='simple';
    else if(c.grass)c.grass=false;
    else if(c.scenery)c.scenery=false;
    else return;
    c.preset='custom';this.graphics.save();this.graphics.sync();this.level++;this.cooldown=performance.now()+8000;
  }
  observe(now,wallMs,rendered,active){
    if(wallMs>2&&wallMs<45){this.periods.push(wallMs);if(this.periods.length>180)this.periods.shift();}
    if(!active||document.hidden||wallMs>250){this.windowAt=now;this.frames=0;this.bad=0;this.panel.hidden=true;return;}
    if(!this.windowAt)this.windowAt=now;if(rendered)this.frames++;
    if(now-this.windowAt<3000)return;
    const sorted=this.periods.slice().sort((a,b)=>a-b);if(sorted.length>30)this.fastPeriod=Math.min(this.fastPeriod,sorted[Math.floor(sorted.length*.2)]);
    const refresh=Math.min(240,Math.round(1000/this.fastPeriod)),target=Math.min(this.graphics.config.frameLimit||refresh,refresh),fps=this.frames*1000/(now-this.windowAt);
    this.windowAt=now;this.frames=0;this.bad=fps<target*.82?this.bad+1:0;
    if(this.bad<2||now<this.cooldown)return;this.bad=0;
    if(this.enabled){this.adjust();return;}
    this.panel.querySelector('p').textContent='Around '+Math.round(fps)+' FPS against a '+target+' FPS target. Automatic adjustment can lower render scale and expensive effects to keep play smooth.';
    this.panel.hidden=false;
  }
}
