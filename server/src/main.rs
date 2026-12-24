mod game;mod protocol;mod identity;mod quick_chat;mod connection_health;
#[path="../../shared/prediction.rs"]mod prediction;
#[path="../../shared/boost_pickups.rs"]mod boost_pickups;
use anyhow::{Context,Result,bail};
use axum::{Json,Router,extract::{State,Path,Query,DefaultBodyLimit},http::StatusCode,routing::{get,post}};
use rocketsim_rs::sim::CarControls;
use serde_json::{Value,json};
use std::{collections::{HashMap,VecDeque},net::SocketAddr,path::PathBuf,sync::{Arc,Mutex,Weak,atomic::{AtomicBool,AtomicU64,AtomicUsize,Ordering}},time::{Duration,Instant}};
use tokio::sync::{Semaphore,mpsc,watch};
use tower_http::services::ServeDir;
use wtransport::{Connection,Endpoint,Identity,ServerConfig,VarInt};
struct Options {
    bind: SocketAddr,
    http: SocketAddr,
    public_url: String,
    origins: Vec<String>,
    cert: Option<String>,
    key: Option<String>,
    pin_certificate: bool,
    seconds: u32,
    max_players: usize,
    assets: PathBuf,
    data_dir: PathBuf,
}
impl Options {
    fn parse() -> Result<Option<Self>> {
        let mut options = Self {
            bind: "127.0.0.1:4433".parse()?,
            http: "127.0.0.1:4434".parse()?,
            public_url: "https://127.0.0.1:4433/play".into(),
            origins: vec![
                "http://localhost:5173".into(),
                "http://127.0.0.1:5173".into(),
                "http://localhost:4173".into(),
                "http://127.0.0.1:4173".into(),
                "http://localhost:4434".into(),
                "http://127.0.0.1:4434".into(),
            ],
            cert: None,
            key: None,
            pin_certificate: false,
            seconds: 300,
            max_players: 64,
            assets: PathBuf::from("dist"),
            data_dir:PathBuf::from("data"),
        };
        let mut args = std::env::args().skip(1);
        let mut custom_origins = false;
        while let Some(arg) = args.next() {
            if arg == "--help" {
                println!(
                    "nitromafia-server [--bind 127.0.0.1:4433] [--http 127.0.0.1:4434] [--public-url https://127.0.0.1:4433/play] [--origin URL] [--cert PEM --key PEM] [--pin-certificate] [--match-seconds 300] [--max-players 64] [--assets dist] [--data-dir data]"
                );
                return Ok(None);
            }
            if arg == "--pin-certificate" {
                options.pin_certificate = true;
                continue;
            }
            let value = args
                .next()
                .with_context(|| format!("Missing value for {arg}"))?;
            match arg.as_str() {
                "--bind" => options.bind = value.parse()?,
                "--http" => options.http = value.parse()?,
                "--public-url" => options.public_url = value,
                "--cert" => options.cert = Some(value),
                "--key" => options.key = Some(value),
                "--match-seconds" => options.seconds = value.parse()?,
                "--max-players" => options.max_players = value.parse()?,
                "--assets" => options.assets = value.into(),
                "--data-dir" => options.data_dir = value.into(),
                "--origin" => {
                    if !custom_origins {
                        options.origins.clear();
                        custom_origins = true;
                    }
                    options.origins.push(value);
                }
                _ => bail!("Unknown option {arg}"),
            }
        }
        if !(1..=3600).contains(&options.seconds) || !(2..=128).contains(&options.max_players) {
            bail!("Invalid match duration or player limit");
        }
        if options.cert.is_some() != options.key.is_some() {
            bail!("Use --cert and --key together");
        }
        if !options.public_url.starts_with("https://") {
            bail!("WebTransport requires an https:// public URL");
        }
        Ok(Some(options))
    }
}


struct LatestInput{packet:protocol::Input,seen:bool,updated:Instant}
struct Join{client:String,player:identity::Player,token:String,mode:String,room:String,v2:bool,prediction:bool,ready:bool}
struct Peer{
    id:u64,client:String,player:identity::Player,token:String,mode:String,room:String,v2:bool,
    alive:AtomicBool,connection:Arc<Connection>,input:Mutex<LatestInput>,events:mpsc::Sender<Value>,snapshots:watch::Sender<Vec<u8>>,prediction:bool,
    chat:Mutex<quick_chat::ChatState>,participating:AtomicBool,
}
impl Peer{fn event(&self,event:Value){if event["type"]=="ended"{self.participating.store(false,Ordering::Relaxed);}if self.events.try_send(event).is_err(){self.alive.store(false,Ordering::Relaxed);self.connection.close(VarInt::from_u32(3),b"Slow control stream");}}}
struct Room{id:String,name:String,mode:String,private:bool,host:String,created:Instant,players:Vec<Arc<Peer>>,started:bool,environment:Value}
#[derive(Default)]struct Lobby{queues:HashMap<String,VecDeque<Arc<Peer>>>,rooms:HashMap<String,Room>}
struct App{
    lobby:Mutex<Lobby>,profiles:Mutex<identity::Profiles>,clients:Mutex<HashMap<String,Weak<Peer>>>,
    next_id:AtomicU64,players:AtomicUsize,matches:AtomicUsize,slots:Arc<Semaphore>,origins:Vec<String>,metadata:Value,rules:game::Rules,
}
fn capacity(mode:&str)->usize{if mode=="2v2"{4}else{2}}
impl App{
    fn online(&self)->usize{
        let mut ids=std::collections::HashSet::new();
        for peer in self.clients.lock().unwrap().values().filter_map(Weak::upgrade){if peer.alive.load(Ordering::Relaxed)&&peer.participating.load(Ordering::Relaxed){ids.insert(peer.player.id.clone());}}
        ids.len()
    }
    fn status(&self)->Value{
        let mut lobby=self.lobby.lock().unwrap();
        for queue in lobby.queues.values_mut(){queue.retain(|p|p.alive.load(Ordering::Relaxed));}
        for room in lobby.rooms.values_mut(){if !room.started{room.players.retain(|p|p.alive.load(Ordering::Relaxed));}}
        lobby.rooms.retain(|_,room|room.started||!room.players.is_empty()||room.created.elapsed()<Duration::from_secs(1800));
        let mut rooms=lobby.rooms.values().filter(|r|!r.private&&!r.started).map(|r|json!({"id":r.id,"name":r.name,"mode":r.mode,"players":r.players.len(),"capacity":capacity(&r.mode),"environment":r.environment})).collect::<Vec<_>>();
        rooms.sort_by_key(|r|r["id"].as_str().unwrap_or("").to_string());
        json!({"online":self.online(),"matches":self.matches.load(Ordering::Relaxed),
            "queues":{"1v1":lobby.queues.get("1v1").map_or(0,|q|q.len()),"2v2":lobby.queues.get("2v2").map_or(0,|q|q.len())},"rooms":rooms})
    }
    fn broadcast(&self){let status=self.status();let clients=self.clients.lock().unwrap();for peer in clients.values().filter_map(Weak::upgrade){if peer.alive.load(Ordering::Relaxed){peer.event(json!({"type":"lobby","lobby":status}));}}}
    fn enqueue(self:&Arc<Self>,peer:Arc<Peer>){
        {let mut clients=self.clients.lock().unwrap();if let Some(old)=clients.insert(peer.client.clone(),Arc::downgrade(&peer)).and_then(|w|w.upgrade()){old.alive.store(false,Ordering::Relaxed);old.connection.close(VarInt::from_u32(0),b"Replaced by new session");}clients.retain(|_,w|w.strong_count()>0);}
        let mut mode=peer.mode.clone();let mut ready=None;let mut environment=Value::Null;
        {
            let mut lobby=self.lobby.lock().unwrap();
            if peer.room.is_empty(){
                let queue=lobby.queues.entry(mode.clone()).or_default();queue.retain(|p|p.alive.load(Ordering::Relaxed));queue.push_back(peer.clone());
                if queue.len()>=capacity(&mode){ready=Some((0..capacity(&mode)).filter_map(|_|queue.pop_front()).collect::<Vec<_>>());}
            }else if let Some(room)=lobby.rooms.get_mut(&peer.room){
                if room.mode=="2v2"&&!peer.v2{peer.event(json!({"type":"error","message":"Refresh the game to join 2v2."}));return;}
                room.players.retain(|p|p.alive.load(Ordering::Relaxed));
                if room.started||room.players.len()>=capacity(&room.mode){peer.event(json!({"type":"error","message":"This room is already full or playing."}));return;}
                mode=room.mode.clone();environment=room.environment.clone();room.players.push(peer.clone());if room.players.len()==capacity(&mode){room.started=true;ready=Some(room.players.clone());}
            }else{peer.event(json!({"type":"error","message":"This room no longer exists."}));return;}
        }
        peer.participating.store(true,Ordering::Relaxed);
        peer.event(json!({"type":"queued","mode":mode,"room":peer.room}));
        if let Some(peers)=ready{let app=self.clone();let id=self.next_id.fetch_add(1,Ordering::Relaxed);self.matches.fetch_add(1,Ordering::Relaxed);std::thread::spawn(move||run_match(app,peers,id,mode,environment));}
        self.broadcast();
    }
}
fn run_match(app:Arc<App>,peers:Vec<Arc<Peer>>,match_id:u64,mode:String,environment:Value){
    let mut game=game::MatchSim::with_teams(app.rules,peers.len()/2);
    let roster=peers.iter().enumerate().map(|(i,p)|json!({"id":p.player.id,"name":p.player.name,"team":i%2,"index":i})).collect::<Vec<_>>();
    for(i,p)in peers.iter().enumerate(){p.chat.lock().unwrap().game=Some(quick_chat::MatchChat{team:i%2,peers:peers.iter().map(Arc::downgrade).collect()});p.input.lock().unwrap().updated=Instant::now();p.event(json!({"type":"matched","matchId":match_id,"team":i%2,"playerIndex":i,"mode":mode,"environment":environment,"players":roster,"tickRate":120,"snapshotRate":60,"duration":app.rules.duration_ticks/120}));}
    let tick_time=Duration::from_nanos(1_000_000_000/120);let mut deadline=Instant::now();let mut finished_at=None;let mut departed=vec![false;peers.len()];
    let mut health = peers.iter().enumerate().map(|(index, peer)| {
        let mut tracker = connection_health::ConnectionHealth::new();
        tracker.sample(peer, index);
        tracker
    }).collect::<Vec<_>>();
    let mut health_at = Instant::now();
    let mut health_ticks = 0;
    let mut tick_costs = Vec::with_capacity(120);
    loop{
        let now=Instant::now();let mut controls=vec![CarControls::default();peers.len()];let mut sequences=vec![0;peers.len()];
        for(i,p)in peers.iter().enumerate(){let input=p.input.lock().unwrap();sequences[i]=input.packet.sequence;
            if input.updated.elapsed()<Duration::from_millis(300){controls[i]=input.packet.controls;}
            if !p.alive.load(Ordering::Relaxed)||input.updated.elapsed()>Duration::from_secs(10){
                if !departed[i]{eprintln!("Match {match_id}: player {} left (connected={}, input_age_ms={})",p.id,p.alive.load(Ordering::Relaxed),input.updated.elapsed().as_millis());}
                departed[i]=true;controls[i]=CarControls::default();
            }
        }
        if game.phase!=game::FINISHED{
            if !game.result_pending(){for team in 0..2{if peers.iter().enumerate().filter(|(i,_)|i%2==team).all(|(i,_)|departed[i]){let event=game.finish(1-team,"opponent_left");for p in &peers{p.event(event.clone());}break;}}}
            for(i,left)in departed.iter().enumerate(){if *left{let mut car=game.arena.pin_mut().get_car(game.cars[i]);car.is_demoed=true;car.demo_respawn_timer=3600.;game.arena.pin_mut().set_car(game.cars[i],car).unwrap();}}
        }
        for event in game.step(controls){for p in &peers{p.event(event.clone());}}
        if game.tick%2==0{
            let legacy=if peers.iter().any(|p|!p.v2){let mut bytes=game.snapshot(0);if peers.iter().any(|p|!p.v2&&p.prediction){for v in game.prediction_state(){protocol::put_f32(&mut bytes,v);}}Some(bytes)}else{None};
            let mut modern=if peers.iter().any(|p|p.v2){Some(game.snapshot_v2(0,0,true))}else{None};
            for(i,p)in peers.iter().enumerate(){
                if p.v2{let packet=modern.as_mut().unwrap();packet[8..12].copy_from_slice(&sequences[i].to_le_bytes());packet[25]=i as u8;p.snapshots.send_replace(packet.clone());}
                else{let mut packet=legacy.as_ref().unwrap().clone();packet[8..12].copy_from_slice(&sequences[i].to_le_bytes());if !p.prediction{packet.truncate(protocol::SNAPSHOT_SIZE);}p.snapshots.send_replace(packet);}
            }
        }
        if game.phase==game::FINISHED{let started=finished_at.get_or_insert(now);if now.duration_since(*started)>=Duration::from_secs(2){break;}}
        tick_costs.push(now.elapsed().as_secs_f64()*1000.);
        health_ticks += 1;
        if health_at.elapsed() >= Duration::from_secs(1) {
            tick_costs.sort_by(f64::total_cmp);
            let p95 = tick_costs[(tick_costs.len()*95/100).min(tick_costs.len()-1)];
            let players = peers.iter().enumerate().map(|(index, peer)| health[index].sample(peer,index)).collect::<Vec<_>>();
            let event = json!({"type":"connection-health","players":players,
                "server":{"tickRate":health_ticks as f64/health_at.elapsed().as_secs_f64(),"tickMs":p95}});
            for peer in &peers { peer.event(event.clone()); }
            health_at = Instant::now();health_ticks = 0;tick_costs.clear();
        }
        deadline+=tick_time;if now.saturating_duration_since(deadline)>Duration::from_millis(250){deadline=now;}
        std::thread::sleep(deadline.saturating_duration_since(Instant::now()));
    }
    if let Err(error)=app.profiles.lock().unwrap().results(peers.iter().enumerate().filter(|(_,p)|!p.token.is_empty()).map(|(i,p)|(p.token.clone(),game.winner==Some(i%2))).collect()){eprintln!("Saving match results: {error}");}
    for p in &peers{p.chat.lock().unwrap().game=None;p.connection.close(VarInt::from_u32(0),b"Match complete");}
    if let Some(p)=peers.first(){if !p.room.is_empty(){
        let mut lobby=app.lobby.lock().unwrap();
        if lobby.rooms.get(&p.room).is_some_and(|r|r.private){lobby.rooms.remove(&p.room);}
        else if let Some(room)=lobby.rooms.get_mut(&p.room){room.players.clear();room.started=false;room.created=Instant::now();}
    }}
    app.matches.fetch_sub(1,Ordering::Relaxed);app.broadcast();
}
async fn serve_peer(connection:Connection,join:Join,app:Arc<App>){
    // New clients prove datagram support before they can fill a queue or room.
    // The opt-in keeps existing clients (which send only after matching) compatible.
    let first_input=if join.ready{
        let result:Result<protocol::Input>=async{
            let bytes=tokio::time::timeout(Duration::from_secs(10),connection.receive_datagram()).await.context("Timed out waiting for the first input datagram")??;
            protocol::Input::decode(&bytes).context("Invalid first input datagram")
        }.await;
        match result{
            Ok(input)=>Some(input),
            Err(error)=>{eprintln!("WebTransport readiness for player {}: {error:#}",join.player.id);connection.close(VarInt::from_u32(4),b"Could not receive game inputs. Check your connection and update your browser.");return;}
        }
    }else{None};
    let connection=Arc::new(connection);let(event_tx,mut events)=mpsc::channel::<Value>(64);let(snapshot_tx,mut snapshots)=watch::channel(Vec::new());
    let id=app.next_id.fetch_add(1,Ordering::Relaxed);
    let peer=Arc::new(Peer{id,client:join.client,player:join.player,token:join.token,mode:join.mode,room:join.room,v2:join.v2,prediction:join.prediction,alive:AtomicBool::new(true),participating:AtomicBool::new(false),connection:connection.clone(),input:Mutex::new(LatestInput{packet:first_input.unwrap_or_default(),seen:first_input.is_some(),updated:Instant::now()}),events:event_tx,snapshots:snapshot_tx,chat:Mutex::new(quick_chat::ChatState::new())});
    app.players.fetch_add(1,Ordering::Relaxed);
    let status_connection=connection.clone();let statuses=tokio::spawn(async move{
        let result:Result<()>=async{let mut stream=status_connection.open_uni().await?.await?;while let Some(event)=events.recv().await{let mut data=serde_json::to_vec(&event)?;data.push(b'\n');tokio::time::timeout(Duration::from_secs(5),stream.write_all(&data)).await??;}Ok(())}.await;
        if let Err(error)=result{eprintln!("Player {id} control stream failed: {error:#}");status_connection.close(VarInt::from_u32(3),b"Control stream failed");}
    });
    let snapshot_connection=connection.clone();let updates=tokio::spawn(async move{
        while snapshots.changed().await.is_ok(){let packet=snapshots.borrow_and_update().clone();if packet.is_empty(){continue;}
            if packet.len()<=1150{let _=snapshot_connection.send_datagram(&packet);}
            else{let count=packet.len().div_ceil(1120);for(i,chunk)in packet.chunks(1120).enumerate(){let mut part=Vec::with_capacity(chunk.len()+12);part.extend_from_slice(b"NMCH");part.extend_from_slice(&packet[4..8]);part.extend([i as u8,count as u8]);part.extend_from_slice(&(packet.len() as u16).to_le_bytes());part.extend_from_slice(chunk);let _=snapshot_connection.send_datagram(&part);}}
        }
    });
    peer.event(json!({"type":"hello","protocol":if peer.v2{2}else{1},"playerId":peer.player.id}));app.enqueue(peer.clone());
    let chat_peer=peer.clone();let commands=tokio::spawn(async move{
        let mut window=Instant::now();let mut count=0;
        while let Ok(mut stream)=chat_peer.connection.accept_uni().await{
            let mut buffer=[0u8;1024];let mut decoder=quick_chat::CommandDecoder::default();
            while let Ok(Some(n))=stream.read(&mut buffer).await{
                if window.elapsed()>=Duration::from_secs(1){window=Instant::now();count=0;}count+=n;if count>8192{return;}
                let Ok(commands)=decoder.push(&buffer[..n])else{return;};
                for command in commands{quick_chat::ChatState::send(&chat_peer.chat,&chat_peer,command);}
            }
        }
    });
    let mut window=Instant::now();let mut packets=0;let mut invalid=0;
    loop{
        let bytes=match connection.receive_datagram().await{Ok(bytes)=>bytes,Err(error)=>{eprintln!("Player {id} disconnected: {error}");break;}};
        if window.elapsed()>=Duration::from_secs(1){window=Instant::now();packets=0;}packets+=1;if packets>300{connection.close(VarInt::from_u32(4),b"Input rate exceeded");break;}
        let Some(packet)=protocol::Input::decode(&bytes)else{invalid+=1;if invalid>10{connection.close(VarInt::from_u32(4),b"Invalid input");break;}continue;};
        let mut latest=peer.input.lock().unwrap();if !latest.seen||protocol::is_newer(packet.sequence,latest.packet.sequence){latest.packet=packet;latest.seen=true;latest.updated=Instant::now();}
    }
    peer.alive.store(false,Ordering::Relaxed);{let mut lobby=app.lobby.lock().unwrap();for queue in lobby.queues.values_mut(){queue.retain(|p|p.id!=id);}for room in lobby.rooms.values_mut(){if !room.started{room.players.retain(|p|p.id!=id);}}lobby.rooms.retain(|_,room|!room.private||room.started||room.id!=peer.room||!room.players.is_empty());}
    statuses.abort();updates.abort();commands.abort();app.players.fetch_sub(1,Ordering::Relaxed);app.broadcast();
}
type ApiResult=std::result::Result<Json<Value>,(StatusCode,Json<Value>)>;
fn bad(message:impl ToString)->(StatusCode,Json<Value>){(StatusCode::BAD_REQUEST,Json(json!({"error":message.to_string()})))}
async fn metadata(State(app):State<Arc<App>>)->Json<Value>{Json(app.metadata.clone())}
async fn health(State(app):State<Arc<App>>)->Json<Value>{Json(json!({"ok":true,"players":app.players.load(Ordering::Relaxed),"matches":app.matches.load(Ordering::Relaxed),"queued":app.status()["queues"]}))}
async fn lobby_status(State(app):State<Arc<App>>)->Json<Value>{Json(app.status())}
async fn presence(State(app):State<Arc<App>>,Json(body):Json<Value>)->ApiResult{
    // Older clients may still send menu heartbeats. They never count as participation.
    app.profiles.lock().unwrap().get(body["token"].as_str().unwrap_or("")).ok_or_else(||bad("Your player session has expired."))?;
    Ok(Json(json!({"online":app.online()})))
}
async fn room_status(State(app):State<Arc<App>>,Path(id):Path<String>)->ApiResult{
    let lobby=app.lobby.lock().unwrap();let room=lobby.rooms.get(&id).ok_or_else(||bad("This room no longer exists."))?;
    if room.started{return Err(bad("This room is already playing."));}
    Ok(Json(json!({"id":room.id,"name":room.name,"mode":room.mode,"environment":room.environment,"capacity":capacity(&room.mode),"players":room.players.iter().filter(|p|p.alive.load(Ordering::Relaxed)).map(|p|json!({"id":p.player.id,"name":p.player.name})).collect::<Vec<_>>()})))
}
async fn session(State(app):State<Arc<App>>,Json(body):Json<Value>)->ApiResult{app.profiles.lock().unwrap().session(&body).map(Json).map_err(bad)}
async fn create_room(State(app):State<Arc<App>>,Json(body):Json<Value>)->ApiResult{
    let player=app.profiles.lock().unwrap().get(body["token"].as_str().unwrap_or("")).ok_or_else(||bad("Your player session has expired."))?;
    let mode=if body["mode"]=="2v2"{"2v2"}else{"1v1"}.to_string();
    let name=body["name"].as_str().unwrap_or("Practice room").trim().chars().filter(|c|!c.is_control()).take(40).collect::<String>();if name.is_empty(){return Err(bad("Enter a room name."));}
    let private=body["private"].as_bool().unwrap_or(false);
    let id=if private{identity::random_key(5).map_err(bad)?}else{name.clone()};let mut lobby=app.lobby.lock().unwrap();
    lobby.rooms.retain(|_,room|room.started||!room.players.is_empty()||room.created.elapsed()<Duration::from_secs(1800));
    if lobby.rooms.contains_key(&id){return Err(bad("A room with this name already exists. Join it or choose another name."));}
    lobby.rooms.retain(|_,room|!room.private||room.host!=player.id||room.started||!room.players.is_empty());
    if lobby.rooms.len()>=512{return Err(bad("The room list is full."));}
    let theme=body["environment"]["timeOfDay"].as_str().unwrap_or("twilight");let theme=if ["day","twilight","night"].contains(&theme){theme}else{"twilight"};
    let brightness=body["environment"]["brightness"].as_f64().unwrap_or(1.).clamp(0.5,1.5);let environment=json!({"timeOfDay":theme,"brightness":brightness});
    lobby.rooms.insert(id.clone(),Room{id:id.clone(),name:name.clone(),mode:mode.clone(),private,host:player.id,created:Instant::now(),players:Vec::new(),started:false,environment});
    Ok(Json(json!({"id":id,"name":name,"mode":mode})))
}
#[tokio::main]
async fn main() -> Result<()> {
    let Some(options) = Options::parse()? else {
        return Ok(());
    };
    game::init();
    let identity = if let (Some(cert), Some(key)) = (&options.cert, &options.key) {
        Identity::load_pemfiles(cert, key).await?
    } else {
        Identity::self_signed_builder()
            .subject_alt_names(["localhost", "127.0.0.1", "::1"])
            .from_now_utc()
            .validity_days(13)
            .build()?
    };
    let hash = identity.certificate_chain().as_slice()[0].hash();
    // Normal PEM certificates use browser PKI validation. Only ephemeral local
    // identities (or explicitly pinned, short-lived certificates) use hashes.
    let cert_hash = if options.cert.is_none() || options.pin_certificate {
        Some(
            hash.as_ref()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect::<String>(),
        )
    } else {
        None
    };
    let config = ServerConfig::builder()
        .with_bind_address(options.bind)
        .with_identity(identity)
        .keep_alive_interval(Some(Duration::from_secs(2)))
        .max_idle_timeout(Some(Duration::from_secs(15)))?
        .build();
    let endpoint = Endpoint::server(config)?;
    let app=Arc::new(App{
        lobby:Mutex::new(Lobby::default()),profiles:Mutex::new(identity::Profiles::open(options.data_dir)?),
        clients:Mutex::new(HashMap::new()),next_id:AtomicU64::new(1),players:AtomicUsize::new(0),matches:AtomicUsize::new(0),
        slots:Arc::new(Semaphore::new(options.max_players)),origins:options.origins,
        metadata:json!({"protocol":1,"protocols":[1,2],"url":options.public_url,"certificateHash":cert_hash,"tickRate":120,"snapshotRate":60}),
        rules:game::Rules{duration_ticks:options.seconds*120,..Default::default()},
    });
    let router=Router::new().route("/api/multiplayer",get(metadata)).route("/health",get(health))
        .route("/api/lobby",get(lobby_status)).route("/api/presence",post(presence)).route("/api/session",post(session))
        .route("/api/rooms",post(create_room)).route("/api/rooms/{id}",get(room_status)).layer(DefaultBodyLimit::max(8192))
        .fallback_service(ServeDir::new(options.assets)).with_state(app.clone());
    let notifier=app.clone();tokio::spawn(async move{let mut interval=tokio::time::interval(Duration::from_secs(2));loop{interval.tick().await;notifier.broadcast();}});
    let listener = tokio::net::TcpListener::bind(options.http).await?;
    println!(
        "Game / connection metadata: http://{}\nWebTransport: {}\nAllowed origins: {}",
        options.http,
        options.bind,
        app.origins.join(", ")
    );
    tokio::spawn(async move {
        if let Err(error) = axum::serve(listener, router).await {
            eprintln!("HTTP server: {error}");
        }
    });
    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => { endpoint.close(VarInt::from_u32(0), b"Server shutdown"); break; }
            incoming = endpoint.accept() => {
                let app = app.clone();
                tokio::spawn(async move {
                    let result: Result<()> = async {
                        let request = tokio::time::timeout(Duration::from_secs(8), incoming).await??;
                        if !app.origins.iter().any(|origin| Some(origin.as_str()) == request.origin()) { request.forbidden().await; return Ok(()); }
                        let path = request.path().to_string();
                        if path.split('?').next() != Some("/play") { request.not_found().await; return Ok(()); }
                        let uri=path.parse::<axum::http::Uri>()?;
                        let Query(query)=Query::<HashMap<String,String>>::try_from_uri(&uri)?;
                        let client=query.get("client").map(String::as_str).unwrap_or("").to_string();
                        if client.is_empty()||client.len()>64||!client.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){request.forbidden().await;return Ok(());}
                        let v2=query.get("protocol").is_some_and(|s|s=="2");
                        let token=query.get("session").cloned().unwrap_or_default();
                        let player=if v2 {let Some(player)=app.profiles.lock().unwrap().get(&token) else {request.forbidden().await;return Ok(());};player}
                            else {identity::Player{id:client.clone(),name:"Driver".into(),customization:json!({}),played:0,wins:0}};
                        let mode=if query.get("mode").is_some_and(|s|s=="2v2"){"2v2"}else{"1v1"}.to_string();
                        let room=query.get("room").cloned().unwrap_or_default();
                        if mode=="2v2"&&!v2 {request.forbidden().await;return Ok(());}
                        let Ok(_permit)=app.slots.clone().try_acquire_owned()else{request.too_many_requests().await;return Ok(());};
                        let prediction=query.get("prediction").is_some_and(|s|s=="1");
                        let ready=query.get("ready").is_some_and(|s|s=="1");
                        let connection=request.accept().await?;
                        serve_peer(connection,Join{client:player.id.clone(),player,token,mode,room,v2,prediction,ready},app).await;Ok(())
                    }.await;
                    if let Err(error) = result { eprintln!("WebTransport session: {error:#}"); }
                });
            }
        }
    }
    Ok(())
}
