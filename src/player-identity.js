export class PlayerIdentity extends EventTarget{
  constructor(){super();this.token='';this.player=null;try{this.token=localStorage.getItem('nitromafia-player-token')||'';this.player=JSON.parse(localStorage.getItem('nitromafia-player')||'null');}catch{}}
  async ensure(){if(!this.loading)this.loading=this.save().catch(error=>{this.loading=null;throw error;});return this.loading;}
  async save(name){
    const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:this.token,...(name===undefined?{}:{name})})});
    const body=await response.json();if(!response.ok)throw Error(body.error||'Could not save your player profile.');
    this.token=body.token;this.player=body.player;try{localStorage.setItem('nitromafia-player-token',this.token);localStorage.setItem('nitromafia-player',JSON.stringify(this.player));}catch{}
    this.dispatchEvent(new Event('change'));return this.player;
  }
}
export const identity=new PlayerIdentity();
