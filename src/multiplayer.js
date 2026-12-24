import { identity } from './player-identity.js';
import { SnapshotClock } from './snapshot-clock.js';
import { GoalReplay } from './goal-replay.js';
const neutral=()=>({throttle:0,steer:0,pitch:0,yaw:0,roll:0,jump:0,boost:0,slide:0});
export const newer=(sequence,previous)=>sequence!==previous&&((sequence-previous)>>>0)<0x80000000;

export function decodeSnapshot(bytes,template,team){
  if(bytes.byteLength<310)return null;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),magic=view.getUint32(0,true),v2=magic===0x32464d4e;
  if(!v2&&magic!==0x31464d4e)return null;
  const count=v2?bytes[24]:2,playerIndex=v2?bytes[25]:team;
  if(![2,4].includes(count)||playerIndex<0||playerIndex>=count)return null;
  const header=v2?28:24,base=header+count*96+60+34,predictionFloats=count*73+53;
  if(bytes.byteLength!==base&&bytes.byteLength!==base+predictionFloats*4)return null;
  const cars=Array.from({length:count},()=>new Float32Array(24)),ball=new Float32Array(15);let offset=header;
  for(const car of cars)for(let i=0;i<24;i++,offset+=4){car[i]=view.getFloat32(offset,true);if(!Number.isFinite(car[i]))return null;}
  for(let i=0;i<15;i++,offset+=4){ball[i]=view.getFloat32(offset,true);if(!Number.isFinite(ball[i]))return null;}
  const state=new Float32Array(template),car=cars[playerIndex];state.set(car.subarray(0,20));state.set(ball,20);
  state[35]=0;state[36]=view.getUint32(4,true);state[37]=car[20];state[38]=car[21];state[39]=car[22];state[41]=car[23];
  for(let i=0;i<34;i++){state[48+i*6+3]=bytes[offset+i]?1:0;state[48+i*6+5]=0;}
  let prediction=null;if(bytes.byteLength>base){prediction=new Float32Array(predictionFloats);for(let i=0;i<predictionFloats;i++){prediction[i]=view.getFloat32(base+i*4,true);if(!Number.isFinite(prediction[i]))return null;}}
  const others=cars.filter((_,i)=>i!==playerIndex);
  return {tick:view.getUint32(4,true),ack:view.getUint32(8,true),remaining:view.getFloat32(12,true),scores:[view.getUint16(16,true),view.getUint16(18,true)],phase:bytes[20]&127,overtime:!!(bytes[20]&128),winner:bytes[21],phaseLeft:view.getUint16(22,true),state,cars,others,opponent:others[0],playerIndex,prediction,arrival:performance.now()};
}

export class Multiplayer extends EventTarget{
  constructor(template,prediction=null){
    super();this.template=new Float32Array(template);this.clientId=crypto.randomUUID();this.epoch=0;this.status='idle';this.frames=[];this.controls=neutral();this.latches=[0,0,0];this.sent=new Map();this.latency=0;
    this.prediction=prediction;this.clock=new SnapshotClock();this.assemblies=new Map();this.replay=new GoalReplay(template);
  }
  emit(type,data={}){this.dispatchEvent(new CustomEvent(type,{detail:data}));}
  async connect(options={}){
    this.disconnect();this.queueOptions=options;this.mode=options.mode==='2v2'?'2v2':'1v1';this.room=options.room||'';const epoch=this.epoch;this.status='connecting';this.team=null;this.frames=[];this.seq=0;this.lastTick=null;this.sent.clear();this.releaseInput();this.emit('status',{status:'connecting'});
    try{
      if(!window.isSecureContext||!window.WebTransport)throw new Error('Online play needs HTTPS and a browser with WebTransport support. On iPad, update to iPadOS 26.4 or newer.');
      this.abort=new AbortController();
      const response=await fetch('/api/multiplayer',{signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(8000)]),cache:'no-store'});
      if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Matchmaking server is unavailable.');
      const metadata=await response.json();if(metadata.protocol!==1||(metadata.certificateHash!==null&&!/^[a-f0-9]{64}$/i.test(metadata.certificateHash)))throw new Error('Incompatible matchmaking server.');
      if(epoch!==this.epoch)return;
      await identity.ensure();if(epoch!==this.epoch)return;
      const url=new URL(metadata.url);url.searchParams.set('client',this.clientId);url.searchParams.set('protocol','2');url.searchParams.set('session',identity.token);url.searchParams.set('mode',this.mode);url.searchParams.set('ready','1');if(this.room)url.searchParams.set('room',this.room);
      if(this.prediction?.supported)url.searchParams.set('prediction','1');
      const transportOptions=metadata.certificateHash?{serverCertificateHashes:[{algorithm:'sha-256',value:Uint8Array.from(metadata.certificateHash.match(/../g),byte=>parseInt(byte,16))}]}:{};
      const transport=new WebTransport(url.href,transportOptions);this.transport=transport;
      transport.closed.then(info=>this.closed(epoch,info?.reason?new Error(info.reason):undefined),error=>this.closed(epoch,error));
      let timeout;await Promise.race([transport.ready,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('The matchmaking connection timed out.')),10000);})]).finally(()=>clearTimeout(timeout));
      if(epoch!==this.epoch){transport.close();return;}
      const datagrams=transport.datagrams;
      // Safari implements the current API; older Chromium/Firefox use .writable.
      const writable=typeof datagrams?.createWritable==='function'?datagrams.createWritable():datagrams?.writable;
      if(!writable?.getWriter||!datagrams?.readable?.getReader)throw new Error('This browser cannot send and receive WebTransport datagrams. Update the browser or iPadOS to play online.');
      this.writer=writable.getWriter();this.writer.closed.catch(error=>this.fail(error,epoch));
      this.readEvents(transport,epoch).catch(error=>this.fail(error,epoch));this.readSnapshots(transport,epoch).catch(error=>this.fail(error,epoch));
      this.inputTimer=setInterval(()=>this.sendInput(),1000/60);this.sendInput();
    }catch(error){this.fail(error,epoch);}
  }
  fail(error,epoch){
    if(epoch!==this.epoch||this.status==='ended'||this.status==='idle'||this.status==='error')return;
    this.status='error';clearInterval(this.inputTimer);this.releaseInput();this.transport?.close();
    this.emit('error',{message:error.message||'The matchmaking connection was lost.'});
  }
  closed(epoch,error){
    if(epoch!==this.epoch||['ended','idle','error'].includes(this.status))return;
    this.fail(error||new Error('The matchmaking connection was lost.'),epoch);
  }
  async readEvents(transport,epoch){
    const incoming=transport.incomingUnidirectionalStreams.getReader();
    while(epoch===this.epoch){
      const {value:stream,done}=await incoming.read();if(done||epoch!==this.epoch)return;
      const reader=stream.getReader(),decoder=new TextDecoder();let pending='';
      while(epoch===this.epoch){
        const {value,done}=await reader.read();if(done||epoch!==this.epoch)break;pending+=decoder.decode(value,{stream:true});if(pending.length>65536)throw new Error('Invalid server event stream.');
        let index;while((index=pending.indexOf('\n'))>=0){const line=pending.slice(0,index);pending=pending.slice(index+1);if(line)this.handleEvent(JSON.parse(line));}
      }
    }
  }
  handleEvent(event){
    if(event.type==='hello'&&![1,2].includes(event.protocol))throw new Error('Incompatible multiplayer protocol.');
    if(event.type==='error')throw new Error(event.message||'Could not join this room.');
    if(event.type==='lobby')this.emit('lobby',event.lobby);
    if(event.type==='queued'){this.mode=event.mode||this.mode;this.room=event.room||'';this.status='queued';this.emit('status',{status:'queued',mode:this.mode,room:this.room});}
    if(event.type==='matched'){
      if(event.team!==0&&event.team!==1)throw new Error('Invalid team assignment.');
      this.team=event.team;this.playerIndex=event.playerIndex??event.team;this.mode=event.mode||'1v1';this.roster=event.players||[];this.matchId=event.matchId;this.environment=event.environment||null;this.status='matched';this.emit('matched',event);
    }
    if(event.type==='goal'){this.replay.onGoal(event,this.latest);this.emit('goal',event);}
    if(event.type==='replay')this.emit('replay',event);
    if(event.type==='demolition')this.emit('demolition',event);
    if(event.type==='boost-pickup')this.emit('boost-pickup',event);
    if(event.type==='connection-health'){this.health={...event,arrival:performance.now()};this.emit('connection-health',this.health);}
    if(event.type==='chat')this.emit('chat',event);
    if(event.type==='notice')this.emit('notice',event);
    if(event.type==='overtime')this.emit('overtime',event);
    if(event.type==='ended'){this.status='ended';this.releaseInput();clearInterval(this.inputTimer);this.emit('ended',event);}
  }
  async readSnapshots(transport,epoch){
    const reader=transport.datagrams.readable.getReader();
    while(epoch===this.epoch){
      const {value,done}=await reader.read();if(done||epoch!==this.epoch)return;if(this.team===null)continue;
      const assembled=this.assemble(value);if(!assembled)continue;const snapshot=decodeSnapshot(assembled,this.template,this.playerIndex??this.team);if(!snapshot||(this.lastTick!==null&&!newer(snapshot.tick,this.lastTick)))continue;
      if(this.latest){
        const kickoff=snapshot.phase===0&&this.latest.phase!==0;
        const respawn=this.latest.state[41]&&!snapshot.state[41],opponentRespawn=this.latest.opponent[23]&&!snapshot.opponent[23];
        if(kickoff||respawn||opponentRespawn){this.frames=[];this.clock.reset();}
        snapshot.snapCamera=kickoff||!!respawn;
      }
      this.lastTick=snapshot.tick;this.latest=snapshot;
      const inputTime=this.sent.get(snapshot.ack);
      if(inputTime!==undefined&&snapshot.ack!==this.lastAck?.sequence){const measured=snapshot.arrival-inputTime;this.latency=this.latency?this.latency*.9+measured*.1:measured;this.lastAck={sequence:snapshot.ack,tick:snapshot.tick,time:inputTime};}
      snapshot.inputTime=this.lastAck?.sequence===snapshot.ack?this.lastAck.time+(snapshot.tick-this.lastAck.tick)/.12:snapshot.arrival-Math.max(16,this.latency);
      snapshot.inputAcknowledged=this.lastAck?.sequence===snapshot.ack;
      this.prediction?.receive(snapshot,snapshot.playerIndex);this.clock.observe(snapshot);
      this.replay.record(snapshot);this.frames.push(snapshot);if(this.frames.length>40)this.frames.shift();this.emit('snapshot',snapshot);
    }
  }

  assemble(packet){
    if(packet.length<12||new DataView(packet.buffer,packet.byteOffset,4).getUint32(0,true)!==0x48434d4e)return packet;
    const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),tick=view.getUint32(4,true),index=packet[8],count=packet[9],total=view.getUint16(10,true);
    if(count<2||count>4||index>=count||total>4096||count!==Math.ceil(total/1120)||packet.length-12!==Math.min(1120,total-index*1120))return null;
    const now=performance.now();for(const [key,value]of this.assemblies)if(now-value.time>200||this.assemblies.size>8)this.assemblies.delete(key);
    let pending=this.assemblies.get(tick);if(!pending){pending={data:new Uint8Array(total),parts:new Set(),time:now};this.assemblies.set(tick,pending);}
    if(pending.data.length!==total)return null;pending.data.set(packet.subarray(12),index*1120);pending.parts.add(index);
    if(pending.parts.size!==count)return null;this.assemblies.delete(tick);return pending.data;
  }
  setControls(controls){
    if(this.latest?.phase===4)controls=neutral();
    const now=performance.now();for(const [index,key] of ['jump','boost','slide'].entries())if(controls[key]&&!this.controls[key])this.latches[index]=now+50;
    const changed=['throttle','steer','pitch','yaw','roll','jump','boost','slide'].some(key=>controls[key]!==this.controls[key]);
    this.controls={...controls};
    if(changed)this.sendInput();
  }
  sendQuickChat(id){
    if(this.status!=='matched'||!Number.isInteger(id)||id<0||id>=16)return;
    this.sendCommand(new Uint8Array([id]));
  }
  sendTextChat(message,teamOnly=false){
    if(this.status!=='matched')return;
    message=Array.from(message.trim()).slice(0,280).join('');if(!message)return;
    const body=new TextEncoder().encode(JSON.stringify({message,teamOnly})),packet=new Uint8Array(body.length+3);
    packet[0]=255;new DataView(packet.buffer).setUint16(1,body.length,true);packet.set(body,3);this.sendCommand(packet);
  }
  sendCommand(packet){
    const epoch=this.epoch,transport=this.transport;
    this.commandChain=(this.commandChain||Promise.resolve()).then(async()=>{
      if(epoch!==this.epoch)return;
      if(!this.commandWriter){const writer=await transport.createUnidirectionalStream().then(stream=>stream.getWriter());if(epoch!==this.epoch){writer.abort().catch(()=>{});return;}this.commandWriter=writer;}
      if(epoch===this.epoch)await this.commandWriter.write(packet);
    }).catch(()=>{if(epoch===this.epoch){this.commandWriter=null;this.emit('notice',{message:'Chat could not send.'});}});
  }
  releaseInput(){this.controls=neutral();this.latches=[0,0,0];}
  sendInput(){
    // One pending write bounds buffering even for a stream with a zero high-water mark.
    if(!['connecting','queued','matched'].includes(this.status)||!this.writer||this.sending)return;
    const now=performance.now();
    if(now-(this.lastInputAt??-Infinity)<8)return;this.lastInputAt=now;
    const packet=new Uint8Array(32),view=new DataView(packet.buffer);view.setUint32(0,0x31494d4e,true);this.seq=(this.seq+1)>>>0;view.setUint32(4,this.seq,true);
    ['throttle','steer','pitch','yaw','roll'].forEach((key,index)=>{const value=Number(this.controls[key])||0;view.setFloat32(8+index*4,Math.max(-1,Math.min(1,value)),true);});
    ['jump','boost','slide'].forEach((key,index)=>{if(this.controls[key]||now<this.latches[index])packet[28]|=1<<index;});
    this.sent.set(this.seq,now);if(this.sent.size>256)this.sent.delete(this.sent.keys().next().value);
    const epoch=this.epoch;this.sending=true;this.writer.write(packet).catch(error=>this.fail(error,epoch)).finally(()=>{if(epoch===this.epoch)this.sending=false;});
  }
  sample(now,dt=0){
    const replay=this.replay.sample(this.status==='matched'?this.latest:null,now);
    if(this.replay.inReplay)return replay||{a:this.latest,b:this.latest,alpha:1};
    const predicted=this.prediction?.update(now,dt,this.controls);if(predicted)return predicted;
    if(!this.frames.length)return null;
    const latest=this.frames[this.frames.length-1],target=this.clock.sample(now,latest.tick);
    if(target>latest.tick){
      const seconds=(target-latest.tick)/120,state=new Float32Array(latest.state),others=latest.others.map(car=>new Float32Array(car)),opponent=others[0];
      for(let i=0;i<3;i++){state[i]+=state[12+i]*seconds;state[20+i]+=state[32+i]*seconds;for(const other of others)other[i]+=other[12+i]*seconds;}
      return {a:latest,b:{state,opponent,others},alpha:1};
    }
    for(let i=this.frames.length-2;i>=0;i--){const a=this.frames[i],b=this.frames[i+1];if(a.tick<=target)return {a,b,alpha:Math.max(0,Math.min(1,(target-a.tick)/(b.tick-a.tick||1)))};}
    return {a:this.frames[0],b:this.frames[0],alpha:1};
  }
  disconnect(){
    this.replay.reset();
    this.health=null;
    this.commandWriter?.abort().catch(()=>{});this.commandWriter=null;this.commandChain=null;this.environment=null;
    this.epoch++;this.status='idle';clearInterval(this.inputTimer);this.abort?.abort();this.releaseInput();this.transport?.close();this.transport=null;this.writer=null;this.sending=false;this.frames=[];this.latest=null;this.lastAck=null;this.lastInputAt=null;this.latency=0;this.prediction?.reset();this.clock.reset();this.assemblies?.clear();
  }
}
