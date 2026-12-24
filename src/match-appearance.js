export class MatchAppearance{
  constructor(sceneRef,graphics){
    this.sceneRef=sceneRef;this.graphics=graphics;this.group=document.createElement('section');this.group.className='settings-option-group';this.group.hidden=true;
    this.group.innerHTML='<h3>This match</h3><p id="match-lighting-info"></p><label class="setting-row">Arena lighting<select id="match-lighting"><option value="room">Room / default</option><option value="day">Daylight</option><option value="twilight">Twilight</option><option value="night">Night</option></select></label><label class="setting-row">Brightness<output id="match-brightness-value">100%</output><input id="match-brightness" type="range" min="0.5" max="1.5" step="0.05" value="1"></label><p>Adjust your view for this match. Your usual graphics settings are kept.</p>';
    document.querySelector('#settings-graphics').prepend(this.group);this.theme=this.group.querySelector('select');this.brightness=this.group.querySelector('input');
    this.theme.onchange=()=>this.apply();this.brightness.oninput=()=>this.apply();
  }
  start(environment){this.environment=environment;this.theme.value='room';this.brightness.value=1;this.group.hidden=false;document.querySelector('#time-of-day').closest('label').hidden=true;this.group.querySelector('#match-lighting-info').textContent=environment?'Room lighting: '+environment.timeOfDay+' · '+Math.round(environment.brightness*100)+'%':'Using your graphics preference as the starting point.';this.apply();}
  apply(){const brightness=Number(this.brightness.value);this.group.querySelector('output').value=Math.round(brightness*100)+'%';this.sceneRef()?.setMatchLighting({timeOfDay:this.theme.value==='room'?this.environment?.timeOfDay||this.graphics.config.timeOfDay:this.theme.value,brightness:(this.environment?.brightness||1)*brightness});}
  end(){this.group.hidden=true;document.querySelector('#time-of-day').closest('label').hidden=false;this.sceneRef()?.setMatchLighting(null);}
}
