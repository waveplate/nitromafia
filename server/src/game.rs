use crate::protocol::{SNAPSHOT_SIZE, put_f32};
use rocketsim_rs::{
    cxx::UniquePtr,
    math::{Angle, Vec3},
    sim::{
        Arena, ArenaConfig, BallState, BoostPadState, CarConfig, CarControls, CarState, GameMode,
        Team,
    },
};
use serde_json::{Value, json};
use std::sync::Once;

pub fn prediction_floats(cars:usize)->usize {crate::prediction::CAR_FLOATS*cars+crate::prediction::BALL_FLOATS+35}

pub const COUNTDOWN: u8 = 0;
pub const PLAYING: u8 = 1;
pub const GOAL: u8 = 2;
pub const FINISHED: u8 = 3;
pub const REPLAY: u8 = 4;

pub fn init() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        let meshes: [&[u8]; 16] = [
            include_bytes!("../../physics/meshes/mesh_0.cmf"),
            include_bytes!("../../physics/meshes/mesh_1.cmf"),
            include_bytes!("../../physics/meshes/mesh_2.cmf"),
            include_bytes!("../../physics/meshes/mesh_3.cmf"),
            include_bytes!("../../physics/meshes/mesh_4.cmf"),
            include_bytes!("../../physics/meshes/mesh_5.cmf"),
            include_bytes!("../../physics/meshes/mesh_6.cmf"),
            include_bytes!("../../physics/meshes/mesh_7.cmf"),
            include_bytes!("../../physics/meshes/mesh_8.cmf"),
            include_bytes!("../../physics/meshes/mesh_9.cmf"),
            include_bytes!("../../physics/meshes/mesh_10.cmf"),
            include_bytes!("../../physics/meshes/mesh_11.cmf"),
            include_bytes!("../../physics/meshes/mesh_12.cmf"),
            include_bytes!("../../physics/meshes/mesh_13.cmf"),
            include_bytes!("../../physics/meshes/mesh_14.cmf"),
            include_bytes!("../../physics/meshes/mesh_15.cmf"),
        ];
        rocketsim_rs::init_from_mem(&meshes, &[]);
    });
}

#[derive(Clone, Copy)]
pub struct Rules {
    pub duration_ticks: u32,
    pub kickoff_ticks: u16,
    pub goal_ticks: u16,
    pub replay_ticks: u16,
}
impl Default for Rules {
    fn default() -> Self {
        Self {
            duration_ticks: 300 * 120,
            kickoff_ticks: 360,
            goal_ticks: 240,
            replay_ticks: 720,
        }
    }
}

pub struct MatchSim {
    pub arena: UniquePtr<Arena>,
    pub cars: Vec<u32>,
    pub tick: u32,
    pub phase: u8,
    pub phase_left: u16,
    pub remaining: u32,
    pub scores: [u16; 2],
    pub overtime: bool,
    pub winner: Option<usize>,
    goal_tick: u32,
    goal_team: usize,
    rules: Rules,
    pickups: crate::boost_pickups::BoostPickupTracker,
}

impl MatchSim {
    pub fn prediction_state(&mut self)->Vec<f32> {
        let mut state=Vec::with_capacity(prediction_floats(self.cars.len()));
        for id in self.cars.clone() {crate::prediction::write_car(&mut state,&self.arena.pin_mut().get_car(id));}
        crate::prediction::write_ball(&mut state,&self.arena.pin_mut().get_ball());
        for i in 0..34 {state.push(self.arena.get_pad_state(i).cooldown);}
        state.push(self.arena.get_tick_count() as f32);
        assert_eq!(state.len(),prediction_floats(self.cars.len()));state
    }
    pub fn new(rules: Rules) -> Self {
        Self::with_teams(rules,1)
    }
    pub fn with_teams(rules: Rules, team_size:usize) -> Self {
        init();
        let mut arena = Arena::new(
            GameMode::Soccar,
            ArenaConfig {
                no_ball_rot: false,
                ..Default::default()
            },
            120,
        );
        let cars=(0..team_size.clamp(1,2)*2).map(|i|arena.pin_mut().add_car(if i%2==0{Team::Blue}else{Team::Orange},CarConfig::octane())).collect();
        let pickups = crate::boost_pickups::BoostPickupTracker::new(&arena);
        let mut game = Self {
            arena,
            cars,
            tick: 0,
            phase: COUNTDOWN,
            phase_left: rules.kickoff_ticks,
            remaining: rules.duration_ticks,
            scores: [0; 2],
            overtime: false,
            winner: None,
            goal_tick: 0,
            goal_team: 0,
            rules,
            pickups,
        };
        game.kickoff();
        game
    }

    fn kickoff(&mut self) {
        for index in 0..self.cars.len() {
            let team=index%2;
            self.arena
                .pin_mut()
                .set_car(
                    self.cars[index],
                    CarState {
                        pos: Vec3::new(if self.cars.len()==4 {if index<2 {-1024.} else {1024.}} else {0.}, if team == 0 { -4608. } else { 4608. }, 17.),
                        rot_mat: Angle {
                            yaw: if team == 0 {
                                std::f32::consts::FRAC_PI_2
                            } else {
                                -std::f32::consts::FRAC_PI_2
                            },
                            ..Default::default()
                        }
                        .to_rotmat(),
                        boost: 100. / 3.,
                        ..Default::default()
                    },
                )
                .unwrap();
            self.arena
                .pin_mut()
                .set_car_controls(self.cars[index], CarControls::default())
                .unwrap();
        }
        self.arena.pin_mut().set_ball(BallState::default());
        for index in 0..self.arena.num_pads() {
            self.arena.pin_mut().set_pad_state(
                index,
                BoostPadState {
                    is_active: true,
                    ..Default::default()
                },
            );
        }
        self.phase = COUNTDOWN;
        self.phase_left = self.rules.kickoff_ticks;
        self.pickups.reset(&self.arena);
    }

    fn step_physics(&mut self, events: &mut Vec<Value>) {
        let before = self.cars.iter().map(|id| self.arena.pin_mut().get_car(*id)).collect::<Vec<_>>();
        self.arena.pin_mut().step(1);
        for (index, previous) in before.iter().enumerate() {
            let current = self.arena.pin_mut().get_car(self.cars[index]);
            if current.is_demoed && !previous.is_demoed {
                events.push(json!({"type":"demolition","playerIndex":index,"team":index%2,
                    "position":[previous.pos.x,previous.pos.y,previous.pos.z]}));
            }
        }
        for pickup in self.pickups.collect(&self.arena) {
            if let Some(index) = self.cars.iter().position(|id| *id == pickup.car) {
                events.push(json!({"type":"boost-pickup","playerIndex":index,"big":pickup.big}));
            }
        }
    }

    pub fn finish(&mut self, winner: usize, reason: &str) -> Value {
        self.phase = FINISHED;
        self.winner = Some(winner);
        json!({"type":"ended","winner":winner,"scores":self.scores,"reason":reason})
    }

    pub fn result_pending(&self)->bool {
        (self.phase == GOAL || self.phase == REPLAY) && (self.overtime || self.remaining == 0 && self.scores[0] != self.scores[1])
    }

    fn time_expired(&mut self, events: &mut Vec<Value>) {
        if self.scores[0] != self.scores[1] {
            events.push(self.finish(
                if self.scores[0] > self.scores[1] {
                    0
                } else {
                    1
                },
                "time",
            ));
        } else {
            self.overtime = true;
            self.kickoff();
            events.push(json!({"type":"overtime"}));
        }
    }

    fn after_goal(&mut self, events: &mut Vec<Value>) {
        if self.overtime { events.push(self.finish(self.goal_team, "overtime")); }
        else if self.remaining == 0 { self.time_expired(events); }
        else { self.kickoff(); }
    }

    pub fn step(&mut self, inputs: impl AsRef<[CarControls]>) -> Vec<Value> {
        self.tick = self.tick.wrapping_add(1);
        let mut events = Vec::new();
        match self.phase {
            COUNTDOWN => {
                self.phase_left = self.phase_left.saturating_sub(1);
                if self.phase_left == 0 {
                    self.phase = PLAYING;
                    events.push(json!({"type":"kickoff"}));
                }
            }
            GOAL => {
                for (index, controls) in inputs.as_ref().iter().copied().enumerate() {
                    self.arena.pin_mut().set_car_controls(self.cars[index], controls).unwrap();
                }
                self.step_physics(&mut events);
                self.phase_left = self.phase_left.saturating_sub(1);
                if self.phase_left == 0 {
                    if self.rules.replay_ticks > 0 {
                        self.phase = REPLAY;
                        self.phase_left = self.rules.replay_ticks;
                        events.push(json!({"type":"replay","goalTick":self.goal_tick,"team":self.goal_team,"ticks":self.rules.replay_ticks}));
                    } else { self.after_goal(&mut events); }
                }
            }
            REPLAY => {
                // Playback uses recorded client states. Keep the authoritative world and clock still.
                self.phase_left = self.phase_left.saturating_sub(1);
                if self.phase_left == 0 { self.after_goal(&mut events); }
            }
            PLAYING => {
                for (index, controls) in inputs.as_ref().iter().copied().enumerate() {
                    self.arena
                        .pin_mut()
                        .set_car_controls(self.cars[index], controls)
                        .unwrap();
                }
                self.step_physics(&mut events);
                if !self.overtime {
                    self.remaining = self.remaining.saturating_sub(1);
                }
                if self.arena.is_ball_scored() {
                    let ball = self.arena.pin_mut().get_ball();
                    let team = if ball.pos.y > 0. { 0 } else { 1 };
                    self.scores[team] = self.scores[team].saturating_add(1);
                    self.goal_tick = self.tick;
                    self.goal_team = team;
                    events.push(json!({"type":"goal","tick":self.tick,"replayTicks":self.rules.replay_ticks,"team":team,"scores":self.scores,"position":[ball.pos.x,ball.pos.y,ball.pos.z],"speed":(ball.vel.x * ball.vel.x + ball.vel.y * ball.vel.y + ball.vel.z * ball.vel.z).sqrt() * 0.036}));
                    if self.overtime && self.rules.replay_ticks == 0 {
                        events.push(self.finish(team, "overtime"));
                    } else {
                        self.phase = GOAL;
                        self.phase_left = self.rules.goal_ticks;
                    }
                } else if self.remaining == 0 && !self.overtime {
                    self.time_expired(&mut events);
                }
            }
            _ => {}
        }
        events
    }

    pub fn snapshot_v2(&mut self,ack:u32,player:usize,prediction:bool)->Vec<u8>{
        let mut packet=self.snapshot(ack);packet[..4].copy_from_slice(b"NMF2");
        packet.splice(24..24,[self.cars.len() as u8,player as u8,0,0]);
        if prediction{for value in self.prediction_state(){put_f32(&mut packet,value);}}
        packet
    }

    pub fn snapshot(&mut self, acknowledgement: u32) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(SNAPSHOT_SIZE);
        bytes.extend_from_slice(b"NMF1");
        bytes.extend_from_slice(&self.tick.to_le_bytes());
        bytes.extend_from_slice(&acknowledgement.to_le_bytes());
        put_f32(&mut bytes, self.remaining as f32 / 120.);
        for score in self.scores {
            bytes.extend_from_slice(&score.to_le_bytes());
        }
        bytes.push(self.phase | if self.overtime { 128 } else { 0 });
        bytes.push(self.winner.map_or(255, |winner| winner as u8));
        bytes.extend_from_slice(&self.phase_left.to_le_bytes());
        for id in self.cars.clone() {
            let car = self.arena.pin_mut().get_car(id);
            for vec in [
                car.pos,
                car.rot_mat.forward,
                car.rot_mat.right,
                car.rot_mat.up,
                car.vel,
            ] {
                for v in [vec.x, vec.y, vec.z] {
                    put_f32(&mut bytes, v);
                }
            }
            for value in [
                car.boost,
                car.is_on_ground as u8 as f32,
                car.has_flip_or_jump() as u8 as f32,
                car.is_supersonic as u8 as f32,
                car.is_boosting as u8 as f32,
                car.ball_hit_info.tick_count_when_hit as f32,
                car.has_jumped as u8 as f32,
                car.has_flipped as u8 as f32,
                car.is_demoed as u8 as f32,
            ] {
                put_f32(&mut bytes, value);
            }
        }
        let ball = self.arena.pin_mut().get_ball();
        for vec in [
            ball.pos,
            ball.rot_mat.forward,
            ball.rot_mat.right,
            ball.rot_mat.up,
            ball.vel,
        ] {
            for value in [vec.x, vec.y, vec.z] {
                put_f32(&mut bytes, value);
            }
        }
        for index in 0..self.arena.num_pads() {
            bytes.push(self.arena.get_pad_state(index).is_active as u8);
        }
        assert_eq!(bytes.len(), 24+self.cars.len()*96+60+34);
        bytes
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const NONE: [CarControls; 2] = [CarControls {
        throttle: 0.,
        steer: 0.,
        pitch: 0.,
        yaw: 0.,
        roll: 0.,
        jump: false,
        boost: false,
        handbrake: false,
    }; 2];
    fn rules() -> Rules {
        Rules {
            duration_ticks: 1200,
            kickoff_ticks: 2,
            goal_ticks: 2,
            replay_ticks: 0,
        }
    }
    #[test]
    fn kickoff_scoring_reset_and_snapshot_are_authoritative() {
        let mut sim = MatchSim::new(rules());
        sim.step(NONE);
        sim.step(NONE);
        assert_eq!(sim.phase, PLAYING);
        let car = sim.arena.pin_mut().get_car(sim.cars[0]);
        assert!((car.boost - 100. / 3.).abs() < 0.01);
        sim.arena.pin_mut().set_ball(BallState {
            pos: Vec3::new(0., 5400., 100.),
            ..Default::default()
        });
        let events = sim.step(NONE);
        assert_eq!(events[0]["type"], "goal");
        assert_eq!(sim.scores, [1, 0]);
        sim.step(NONE);
        sim.step(NONE);
        assert_eq!(sim.phase, COUNTDOWN);
        assert_eq!(sim.arena.pin_mut().get_ball().pos.y, 0.);
        let snapshot = sim.snapshot(42);
        assert_eq!(snapshot.len(), SNAPSHOT_SIZE);
        assert_eq!(u32::from_le_bytes(snapshot[8..12].try_into().unwrap()), 42);
        assert_eq!(u16::from_le_bytes(snapshot[16..18].try_into().unwrap()), 1);
    }
    #[test]
    fn prediction_state_preserves_jump_rotation_and_motor_state() {
        let mut sim=MatchSim::new(rules());sim.step(NONE);sim.step(NONE);
        for i in 0..45 {sim.step([CarControls{throttle:1.,steer:0.3,pitch:-0.5,boost:true,jump:i<14||i>25,..Default::default()},CarControls::default()]);}
        let wire=sim.prediction_state();assert_eq!(wire.len(),crate::prediction::STATE_FLOATS);
        let before=sim.arena.pin_mut().get_car(sim.cars[0]);let restored=crate::prediction::read_car(&wire);
        assert_eq!(before.pos,restored.pos);assert_eq!(before.ang_vel,restored.ang_vel);assert_eq!(before.rot_mat,restored.rot_mat);
        assert_eq!(before.jump_time,restored.jump_time);assert_eq!(before.has_flipped,restored.has_flipped);assert_eq!(before.boost,restored.boost);
        let ball=sim.arena.pin_mut().get_ball();let restored_ball=crate::prediction::read_ball(&wire[crate::prediction::CAR_FLOATS*2..]);assert_eq!(ball.ang_vel,restored_ball.ang_vel);
        assert!(crate::protocol::SNAPSHOT_SIZE+wire.len()*4<1150,"prediction must fit one QUIC datagram");
    }

    #[test]
    fn goal_celebration_keeps_car_controls_and_physics_running() {
        let mut sim = MatchSim::new(Rules { goal_ticks: 120, ..rules() });
        sim.step(NONE);
        sim.step(NONE);
        sim.arena.pin_mut().set_ball(BallState { pos: Vec3::new(0., 5400., 100.), ..Default::default() });
        sim.step(NONE);
        assert_eq!(sim.phase, GOAL);
        let before = sim.arena.pin_mut().get_car(sim.cars[0]);
        let remaining = sim.remaining;
        for _ in 0..60 {
            let events = sim.step([CarControls { throttle: 1., boost: true, ..Default::default() }, CarControls::default()]);
            assert!(events.iter().all(|event| event["type"] == "boost-pickup"), "Celebrations may collect boost but must not score or restart early: {events:?}");
        }
        let after = sim.arena.pin_mut().get_car(sim.cars[0]);
        assert!(after.pos.y > before.pos.y + 50.);
        assert!(after.boost < before.boost);
        assert_eq!(sim.phase, GOAL);
        assert_eq!(sim.scores, [1, 0]);
        assert_eq!(sim.remaining, remaining);
    }

    #[test]
    fn replay_freezes_physics_clock_and_boost_until_kickoff() {
        for team_size in [1,2] {
            let mut sim=MatchSim::with_teams(Rules{replay_ticks:6,..rules()},team_size);
            let controls=vec![CarControls{throttle:1.,boost:true,..Default::default()};team_size*2];
            sim.step(&controls);sim.step(&controls);
            sim.arena.pin_mut().set_ball(BallState{pos:Vec3::new(0.,5400.,100.),..Default::default()});
            let events=sim.step(&controls);
            assert_eq!(events[0]["tick"],sim.tick);assert_eq!(events[0]["replayTicks"],6);
            sim.step(&controls);let events=sim.step(&controls);
            assert_eq!(sim.phase,REPLAY);assert_eq!(events.last().unwrap()["type"],"replay");
            let before=sim.prediction_state();let remaining=sim.remaining;
            for _ in 0..5 { assert!(sim.step(&controls).is_empty()); }
            assert_eq!(sim.prediction_state(),before);assert_eq!(sim.remaining,remaining);assert_eq!(sim.scores,[1,0]);
            sim.step(&controls);assert_eq!(sim.phase,COUNTDOWN);assert_eq!(sim.phase_left,2);
            assert_eq!(sim.arena.pin_mut().get_ball().pos.y,0.);
        }
    }

    #[test]
    fn winning_goals_finish_after_the_replay() {
        for overtime in [false,true] {
            let mut sim=MatchSim::new(Rules{replay_ticks:3,..rules()});
            sim.step(NONE);sim.step(NONE);sim.overtime=overtime;sim.remaining=1;
            sim.arena.pin_mut().set_ball(BallState{pos:Vec3::new(0.,-5400.,100.),..Default::default()});
            let events=sim.step(NONE);assert_eq!(sim.phase,GOAL);assert!(sim.result_pending());
            assert!(events.iter().all(|e|e["type"]!="ended"));
            for _ in 0..4 {sim.step(NONE);assert_ne!(sim.phase,FINISHED);}
            let events=sim.step(NONE);assert_eq!(sim.phase,FINISHED);assert_eq!(sim.winner,Some(1));
            assert_eq!(events.last().unwrap()["reason"],if overtime{"overtime"}else{"time"});
        }
    }

    #[test]
    fn tied_clock_enters_overtime_and_next_goal_finishes() {
        let mut sim = MatchSim::new(Rules {
            duration_ticks: 1,
            ..rules()
        });
        sim.step(NONE);
        sim.step(NONE);
        sim.step(NONE);
        assert!(sim.overtime);
        assert_eq!(sim.phase, COUNTDOWN);
        sim.step(NONE);
        sim.step(NONE);
        sim.arena.pin_mut().set_ball(BallState {
            pos: Vec3::new(0., -5400., 100.),
            ..Default::default()
        });
        let events = sim.step(NONE);
        assert_eq!(sim.phase, FINISHED);
        assert_eq!(sim.winner, Some(1));
        assert_eq!(events.last().unwrap()["reason"], "overtime");
    }

    #[test]
    fn demolition_is_reported_and_engine_respawns_the_car() {
        let mut sim = MatchSim::new(rules());
        sim.step(NONE);
        sim.step(NONE);
        let mut car = sim.arena.pin_mut().get_car(sim.cars[0]);
        car.is_demoed = true;
        car.demo_respawn_timer = 0.1;
        sim.arena.pin_mut().set_car(sim.cars[0], car).unwrap();
        let snapshot = sim.snapshot(0);
        assert_eq!(
            f32::from_le_bytes(snapshot[116..120].try_into().unwrap()),
            1.
        );
        for _ in 0..30 {
            sim.step(NONE);
        }
        let car = sim.arena.pin_mut().get_car(sim.cars[0]);
        assert!(!car.is_demoed);
        assert!((car.boost - 100. / 3.).abs() < 0.01);
        let snapshot = sim.snapshot(0);
        assert_eq!(
            f32::from_le_bytes(snapshot[116..120].try_into().unwrap()),
            0.
        );
    }
}
