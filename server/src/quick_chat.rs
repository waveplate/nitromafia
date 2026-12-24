use std::{collections::VecDeque,sync::{Mutex,Weak,OnceLock},time::{Duration,Instant}};
use serde_json::{Value,json};
use crate::Peer;
pub struct MatchChat{pub team:usize,pub peers:Vec<Weak<Peer>>}
#[derive(Debug,PartialEq)]
pub enum Command{Quick(u8),Text{message:String,team_only:bool}}
// Existing quick-chat bytes stay compatible; 255 introduces a length-prefixed JSON message.
#[derive(Default)]
pub struct CommandDecoder{pending:Vec<u8>}
impl CommandDecoder{
    pub fn push(&mut self,bytes:&[u8])->Result<Vec<Command>,()>{
        self.pending.extend_from_slice(bytes);let mut commands=Vec::new();let mut offset=0;
        while offset<self.pending.len(){
            let id=self.pending[offset];
            if id<16{commands.push(Command::Quick(id));offset+=1;continue;}
            if id!=255{return Err(());}
            if self.pending.len()-offset<3{break;}
            let size=u16::from_le_bytes([self.pending[offset+1],self.pending[offset+2]])as usize;
            if size==0||size>2048{return Err(());}
            if self.pending.len()-offset<3+size{break;}
            let value:Value=serde_json::from_slice(&self.pending[offset+3..offset+3+size]).map_err(|_|())?;
            let message=clean_message(value["message"].as_str().ok_or(())?);
            if !message.is_empty(){commands.push(Command::Text{message,team_only:value["teamOnly"].as_bool().unwrap_or(false)});}
            offset+=3+size;
        }
        self.pending.drain(..offset);Ok(commands)
    }
}
fn clean_message(message:&str)->String{message.chars().filter(|c|!c.is_control()&&!matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')).take(280).collect::<String>().trim().to_string()}
pub struct ChatState{pub game:Option<MatchChat>,recent:VecDeque<Instant>}
impl ChatState{
    pub fn new()->Self{Self{game:None,recent:VecDeque::new()}}
    pub fn send(state:&Mutex<Self>,sender:&Peer,command:Command){
        static GROUPS:OnceLock<Value>=OnceLock::new();
        let groups=GROUPS.get_or_init(||serde_json::from_str(include_str!("../../shared/quick-chat.json")).expect("Bundled quick chat"));
        let mut state=state.lock().unwrap();let now=Instant::now();state.recent.retain(|t|now.duration_since(*t)<Duration::from_secs(4));
        if state.recent.len()>=4{sender.event(json!({"type":"notice","message":"Chat: wait a moment before sending more."}));return;}
        if state.game.is_none(){return;}state.recent.push_back(now);
        let game=state.game.as_ref().unwrap();
        let (message,team_only)=match command{
            Command::Quick(id)=>{let group=&groups[(id/4)as usize];(group["messages"][(id%4)as usize].as_str().unwrap().to_string(),group["teamOnly"].as_bool().unwrap_or(false))},
            Command::Text{message,team_only}=>(message,team_only),
        };
        let event=json!({"type":"chat","playerId":sender.player.id,"name":sender.player.name,"team":game.team,"teamOnly":team_only,"message":message});
        for(index,peer)in game.peers.iter().enumerate(){if !team_only||index%2==game.team{if let Some(peer)=peer.upgrade(){if peer.alive.load(std::sync::atomic::Ordering::Relaxed){peer.event(event.clone());}}}}
    }
}
#[cfg(test)]mod tests{
    use super::*;
    fn packet(message:&str)->Vec<u8>{let body=serde_json::to_vec(&json!({"message":message,"teamOnly":true})).unwrap();let mut bytes=vec![255];bytes.extend_from_slice(&(body.len()as u16).to_le_bytes());bytes.extend(body);bytes}
    #[test]fn fragmented_and_coalesced_commands(){
        let mut decoder=CommandDecoder::default();let mut bytes=packet("Hello 🏎");bytes.push(3);
        for byte in &bytes[..bytes.len()-1]{let result=decoder.push(&[*byte]).unwrap();if *byte==b'}'{assert_eq!(result,vec![Command::Text{message:"Hello 🏎".into(),team_only:true}]);}else{assert!(result.is_empty());}}
        assert_eq!(decoder.push(&[3,4]).unwrap(),vec![Command::Quick(3),Command::Quick(4)]);
        let mut combined=packet("First");combined.extend(packet("Second"));assert_eq!(decoder.push(&combined).unwrap().len(),2);
    }
    #[test]fn rejects_invalid_and_oversized_messages(){
        assert!(CommandDecoder::default().push(&[255,1,9]).is_err());
        assert!(CommandDecoder::default().push(&[255,1,0,0xff]).is_err());
        assert!(CommandDecoder::default().push(&[16]).is_err());
    }
    #[test]fn bounds_and_cleans_text(){
        assert_eq!(clean_message("  hi\n\u{202e}there\0  "),"hithere");
        let result=CommandDecoder::default().push(&packet(&"🚗".repeat(400))).unwrap();
        assert_eq!(result,vec![Command::Text{message:"🚗".repeat(280),team_only:true}]);
        assert!(CommandDecoder::default().push(&packet(" \n ")).unwrap().is_empty());
    }
}
