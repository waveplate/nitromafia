use rocketsim_rs::{
    cxx::UniquePtr,
    math::{Angle, Vec3},
    sim::{
        Arena, ArenaConfig, BallState, BoostPadState, CarConfig, CarControls, CarState, GameMode,
        Team,
    },
};
use std::cell::RefCell;
#[path = "../../shared/prediction.rs"]
mod prediction;

struct Game {
    arena: UniquePtr<Arena>,
    car: u32,
    state: Box<[f32; 256]>,
}
thread_local! { static GAME: RefCell<Option<Game>> = const { RefCell::new(None) }; }
struct Prediction {
    game: Game,
    cars: [u32;4],
    team: usize,
    count: usize,
    input: Box<[f32;prediction::CAR_FLOATS*4+prediction::BALL_FLOATS+35]>,
    other: Box<[f32;72]>,
}
thread_local! { static PREDICTION: RefCell<Option<Prediction>> = const { RefCell::new(None) }; }

fn ensure_prediction(slot:&mut Option<Prediction>)->&mut Prediction {
    slot.get_or_insert_with(||{
        let mut arena=Arena::new(GameMode::Soccar,ArenaConfig{no_ball_rot:false,..Default::default()},120);
        let cars=std::array::from_fn(|i|arena.pin_mut().add_car(if i%2==0{Team::Blue}else{Team::Orange},CarConfig::octane()));
        Prediction{game:Game{arena,car:cars[0],state:Box::new([0.;256])},cars,team:0,count:2,input:Box::new([0.;prediction::CAR_FLOATS*4+prediction::BALL_FLOATS+35]),other:Box::new([0.;72])}
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn predict_buffer()->*mut f32 { PREDICTION.with_borrow_mut(|slot|ensure_prediction(slot).input.as_mut_ptr()) }
#[unsafe(no_mangle)]
pub extern "C" fn predict_restore(team:u32,tick:u32) {predict_restore_v2(team,2,tick)}
#[unsafe(no_mangle)]
pub extern "C" fn predict_restore_v2(team:u32,count:u32,_tick:u32) {
    PREDICTION.with_borrow_mut(|slot|{
        let p=ensure_prediction(slot);p.count=if count==4 {4}else{2};p.team=(team as usize).min(p.count-1);p.game.car=p.cars[p.team];
        // Match ticks include frozen kickoffs; physics ticks do not. Ball-hit
        // impulse cooldowns must use the exact authoritative physics clock.
        p.game.arena.pin_mut().set_tick_count(p.input[prediction::CAR_FLOATS*p.count+prediction::BALL_FLOATS+34] as u64);
        for i in 0..4 {
            if i>=p.count {p.game.arena.pin_mut().set_car(p.cars[i],CarState{pos:Vec3::new(100000.,0.,10000.),is_demoed:true,demo_respawn_timer:3600.,..Default::default()}).unwrap();continue;}
            let mut car=prediction::read_car(&p.input[i*prediction::CAR_FLOATS..]);
            // Respawn locations are randomized. Wait for the authoritative
            // respawn instead of predicting a different location every replay.
            if car.is_demoed {car.demo_respawn_timer=3600.;}
            p.game.arena.pin_mut().set_car(p.cars[i],car).unwrap();
            p.game.arena.pin_mut().set_car_controls(p.cars[i],car.last_controls).unwrap();
        }
        let ball=prediction::read_ball(&p.input[prediction::CAR_FLOATS*p.count..]);p.game.arena.pin_mut().set_ball(ball);
        for i in 0..34 {
            let cooldown=p.input[prediction::CAR_FLOATS*p.count+prediction::BALL_FLOATS+i];
            p.game.arena.pin_mut().set_pad_state(i,BoostPadState{is_active:cooldown<=0.,cooldown,..Default::default()});
        }
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn predict_step(throttle:f32,steer:f32,pitch:f32,yaw:f32,roll:f32,jump:i32,boost:i32,slide:i32,ticks:u32) {
    PREDICTION.with_borrow_mut(|slot|{
        let p=ensure_prediction(slot);p.game.arena.pin_mut().set_car_controls(p.game.car,CarControls{throttle,steer,pitch,yaw,roll,jump:jump!=0,boost:boost!=0,handbrake:slide!=0}).unwrap();p.game.arena.pin_mut().step(ticks.min(120));
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn predict_state()->*const f32 {PREDICTION.with_borrow_mut(|slot|{let p=ensure_prediction(slot);snapshot(&mut p.game);p.game.state.as_ptr()})}
#[unsafe(no_mangle)]
pub extern "C" fn predict_other()->*const f32 {predict_others()}
#[unsafe(no_mangle)]
pub extern "C" fn predict_others()->*const f32 {
    PREDICTION.with_borrow_mut(|slot|{
        let p=ensure_prediction(slot);let mut slot=0;p.other.fill(0.);
        for i in 0..p.count {if i==p.team{continue;}
            let c=p.game.arena.pin_mut().get_car(p.cars[i]);let o=slot*24;
            for (i,v) in [c.pos,c.rot_mat.forward,c.rot_mat.right,c.rot_mat.up,c.vel].into_iter().enumerate(){write_vec(&mut p.other[o+i*3..o+i*3+3],v);}
            p.other[o+15..o+24].copy_from_slice(&[c.boost,c.is_on_ground as u8 as f32,c.has_flip_or_jump() as u8 as f32,c.is_supersonic as u8 as f32,c.is_boosting as u8 as f32,c.ball_hit_info.tick_count_when_hit as f32,c.has_jumped as u8 as f32,c.has_flipped as u8 as f32,c.is_demoed as u8 as f32]);slot+=1;
        }p.other.as_ptr()
    })
}

fn write_vec(out: &mut [f32], v: Vec3) {
    out.copy_from_slice(&[v.x, v.y, v.z]);
}
fn snapshot(g: &mut Game) {
    let car = g.arena.pin_mut().get_car(g.car);
    let ball = g.arena.pin_mut().get_ball();
    let s = &mut g.state;
    write_vec(&mut s[0..3], car.pos);
    for (start, v) in [
        (3, car.rot_mat.forward),
        (6, car.rot_mat.right),
        (9, car.rot_mat.up),
        (12, car.vel),
        (20, ball.pos),
        (23, ball.rot_mat.forward),
        (26, ball.rot_mat.right),
        (29, ball.rot_mat.up),
        (32, ball.vel),
    ] {
        write_vec(&mut s[start..start + 3], v);
    }
    s[15] = car.boost;
    s[16] = car.is_on_ground as u8 as f32;
    s[17] = car.has_flip_or_jump() as u8 as f32;
    s[18] = car.is_supersonic as u8 as f32;
    s[19] = car.is_boosting as u8 as f32;
    s[35] = g.arena.is_ball_scored() as u8 as f32;
    s[36] = g.arena.get_tick_count() as f32;
    s[37] = car.ball_hit_info.tick_count_when_hit as f32;
    s[38] = car.has_jumped as u8 as f32;
    s[39] = car.has_flipped as u8 as f32;
    s[40] = g.arena.num_pads() as f32;
    s[41] = car.is_demoed as u8 as f32;
    for i in 0..g.arena.num_pads() {
        let c = g.arena.get_pad_config(i);
        let p = g.arena.get_pad_state(i);
        let o = 48 + i * 6;
        write_vec(&mut s[o..o + 3], c.position);
        s[o + 3] = p.is_active as u8 as f32;
        s[o + 4] = c.is_big as u8 as f32;
        s[o + 5] = p.cooldown;
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_init() {
    let meshes: [&[u8]; 16] = [
        include_bytes!("../meshes/mesh_0.cmf"),
        include_bytes!("../meshes/mesh_1.cmf"),
        include_bytes!("../meshes/mesh_2.cmf"),
        include_bytes!("../meshes/mesh_3.cmf"),
        include_bytes!("../meshes/mesh_4.cmf"),
        include_bytes!("../meshes/mesh_5.cmf"),
        include_bytes!("../meshes/mesh_6.cmf"),
        include_bytes!("../meshes/mesh_7.cmf"),
        include_bytes!("../meshes/mesh_8.cmf"),
        include_bytes!("../meshes/mesh_9.cmf"),
        include_bytes!("../meshes/mesh_10.cmf"),
        include_bytes!("../meshes/mesh_11.cmf"),
        include_bytes!("../meshes/mesh_12.cmf"),
        include_bytes!("../meshes/mesh_13.cmf"),
        include_bytes!("../meshes/mesh_14.cmf"),
        include_bytes!("../meshes/mesh_15.cmf"),
    ];
    rocketsim_rs::init_from_mem(&meshes, &[]);
    let mut arena = Arena::new(
        GameMode::Soccar,
        ArenaConfig {
            no_ball_rot: false,
            ..Default::default()
        },
        120,
    );
    let car = arena.pin_mut().add_car(Team::Blue, CarConfig::octane());
    GAME.with_borrow_mut(|slot| {
        *slot = Some(Game {
            arena,
            car,
            state: Box::new([0.; 256]),
        })
    });
    sim_reset();
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_state() -> *const f32 {
    GAME.with_borrow_mut(|slot| {
        let g = slot.as_mut().unwrap();
        snapshot(g);
        g.state.as_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_reset() {
    GAME.with_borrow_mut(|slot| {
        let g = slot.as_mut().unwrap();
        let car = CarState {
            pos: Vec3::new(0., -3000., 17.),
            rot_mat: Angle {
                yaw: std::f32::consts::FRAC_PI_2,
                ..Default::default()
            }
            .to_rotmat(),
            boost: 100.,
            ..Default::default()
        };
        g.arena.pin_mut().set_car(g.car, car).unwrap();
        g.arena
            .pin_mut()
            .set_car_controls(g.car, CarControls::default())
            .unwrap();
        g.arena.pin_mut().set_ball(BallState::default());
        for i in 0..g.arena.num_pads() {
            g.arena.pin_mut().set_pad_state(
                i,
                BoostPadState {
                    is_active: true,
                    ..Default::default()
                },
            );
        }
        snapshot(g);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_step(
    throttle: f32,
    steer: f32,
    pitch: f32,
    yaw: f32,
    roll: f32,
    jump: i32,
    boost: i32,
    slide: i32,
    ticks: u32,
    unlimited: i32,
) {
    GAME.with_borrow_mut(|slot| {
        let g = slot.as_mut().unwrap();
        let controls = CarControls {
            throttle: throttle.clamp(-1., 1.),
            steer: steer.clamp(-1., 1.),
            pitch: pitch.clamp(-1., 1.),
            yaw: yaw.clamp(-1., 1.),
            roll: roll.clamp(-1., 1.),
            jump: jump != 0,
            boost: boost != 0,
            handbrake: slide != 0,
        };
        g.arena.pin_mut().set_car_controls(g.car, controls).unwrap();
        for _ in 0..ticks.min(1200) {
            if unlimited != 0 {
                let mut car = g.arena.pin_mut().get_car(g.car);
                car.boost = 100.;
                g.arena.pin_mut().set_car(g.car, car).unwrap();
            }
            g.arena.pin_mut().step(1);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_ball(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32) {
    GAME.with_borrow_mut(|slot| {
        let g = slot.as_mut().unwrap();
        g.arena.pin_mut().set_ball(BallState {
            pos: Vec3::new(x, y, z),
            vel: Vec3::new(vx, vy, vz),
            ..Default::default()
        });
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn sim_car(x: f32, y: f32, z: f32, yaw: f32, vx: f32, vy: f32, vz: f32) {
    GAME.with_borrow_mut(|slot| {
        let g = slot.as_mut().unwrap();
        g.arena
            .pin_mut()
            .set_car(
                g.car,
                CarState {
                    pos: Vec3::new(x, y, z),
                    rot_mat: Angle {
                        yaw,
                        ..Default::default()
                    }
                    .to_rotmat(),
                    vel: Vec3::new(vx, vy, vz),
                    boost: 100.,
                    ..Default::default()
                },
            )
            .unwrap();
    });
}
fn main() {}
