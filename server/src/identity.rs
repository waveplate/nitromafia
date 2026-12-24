use anyhow::{Context,Result,bail};
use serde::{Deserialize,Serialize};
use serde_json::{Value,json};
use std::{collections::HashMap,fs,io::{Read,Write},path::PathBuf};

#[derive(Clone,Serialize,Deserialize)]
pub struct Player{
    pub id:String,pub name:String,
    #[serde(default)] pub customization:Value,
    #[serde(default)] pub played:u32,
    #[serde(default)] pub wins:u32,
}
pub fn random_key(bytes:usize)->Result<String>{let mut data=vec![0;bytes];fs::File::open("/dev/urandom")?.read_exact(&mut data)?;Ok(data.iter().map(|v|format!("{v:02x}")).collect())}
pub struct Profiles{path:PathBuf,players:HashMap<String,Player>}
impl Profiles{
    pub fn open(directory:PathBuf)->Result<Self>{
        fs::create_dir_all(&directory)?;let path=directory.join("players.json");
        let players=if path.exists(){serde_json::from_slice(&fs::read(&path)?).context("Invalid player database")?}else{HashMap::new()};
        Ok(Self{path,players})
    }
    fn save(&self)->Result<()>{
        let temp=self.path.with_extension("next");let mut file=fs::File::create(&temp)?;file.write_all(&serde_json::to_vec(&self.players)?)?;file.sync_all()?;fs::rename(temp,&self.path)?;Ok(())
    }
    pub fn get(&self,token:&str)->Option<Player>{self.players.get(token).cloned()}
    pub fn session(&mut self,body:&Value)->Result<Value>{
        let requested=body["name"].as_str().map(str::trim);
        if let Some(name)=requested{if !(2..=24).contains(&name.chars().count())||!name.chars().all(|c|c.is_alphanumeric()||" _-".contains(c)){bail!("Use 2–24 letters, numbers, spaces, underscores or hyphens");}}
        let mut changed=false;
        let supplied=body["token"].as_str().unwrap_or("");
        // Display names are labels, not account credentials or reserved identifiers.
        let token=if self.players.contains_key(supplied){supplied.to_string()}else{
            if self.players.len()>=10000{bail!("The player registry is full");}
            let token=random_key(32)?;let(mut id,mut name);
            loop{id=random_key(8)?;name=format!("Driver-{}",&id[..8]);if !self.players.values().any(|p|p.id==id){break;}}
            changed=true;self.players.insert(token.clone(),Player{id,name,customization:json!({}),played:0,wins:0});token
        };
        if let Some(name)=requested{
            let player=self.players.get_mut(&token).unwrap();if player.name!=name{player.name=name.into();changed=true;}
        }
        if changed{self.save()?;}Ok(json!({"token":token,"player":self.players[&token]}))
    }
    pub fn results(&mut self,results:Vec<(String,bool)>)->Result<()>{
        for(token,won)in results{if let Some(player)=self.players.get_mut(&token){player.played=player.played.saturating_add(1);if won{player.wins=player.wins.saturating_add(1);}}}self.save()
    }
}
