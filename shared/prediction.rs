// Explicit floats rather than native struct bytes: Rust/C++ padding and WASM
// alignment are different. This state is sent by the authoritative server only.
use rocketsim_rs::{math::{RotMat, Vec3}, sim::{BallState, CarControls, CarState}};

pub const CAR_FLOATS: usize = 73;
pub const BALL_FLOATS: usize = 18;
pub const STATE_FLOATS: usize = CAR_FLOATS * 2 + BALL_FLOATS + 34 + 1;

fn vec(out: &mut Vec<f32>, v: Vec3) { out.extend([v.x,v.y,v.z]); }
pub fn write_car(out: &mut Vec<f32>, c: &CarState) {
    let start=out.len();
    for v in [c.pos,c.rot_mat.forward,c.rot_mat.right,c.rot_mat.up,c.vel,c.ang_vel] { vec(out,v); }
    out.push(c.is_on_ground as u8 as f32);
    out.extend(c.wheels_with_contact.map(|v|v as u8 as f32));
    out.extend([c.has_jumped as u8 as f32,c.has_double_jumped as u8 as f32,c.has_flipped as u8 as f32]);
    vec(out,c.flip_rel_torque);
    out.extend([c.jump_time,c.flip_time,c.is_flipping as u8 as f32,c.is_jumping as u8 as f32,c.air_time,c.air_time_since_jump,c.boost,c.time_since_boosted,c.is_boosting as u8 as f32,c.boosting_time,c.is_supersonic as u8 as f32,c.supersonic_time,c.handbrake_val,c.is_auto_flipping as u8 as f32,c.auto_flip_timer,c.auto_flip_torque_scale,c.world_contact.has_contact as u8 as f32]);
    vec(out,c.world_contact.contact_normal);
    out.extend([c.car_contact.other_car_id as f32,c.car_contact.cooldown_timer,c.is_demoed as u8 as f32,c.demo_respawn_timer,c.ball_hit_info.is_valid as u8 as f32]);
    for v in [c.ball_hit_info.relative_pos_on_ball,c.ball_hit_info.ball_pos,c.ball_hit_info.extra_hit_vel] { vec(out,v); }
    out.extend([c.ball_hit_info.tick_count_when_hit as f32,c.ball_hit_info.tick_count_when_extra_impulse_applied as f32]);
    let k=c.last_controls;
    out.extend([k.throttle,k.steer,k.pitch,k.yaw,k.roll,k.jump as u8 as f32,k.boost as u8 as f32,k.handbrake as u8 as f32]);
    assert_eq!(out.len()-start,CAR_FLOATS);
}
struct Reader<'a>{data:&'a [f32],i:usize}
impl Reader<'_>{
    fn f(&mut self)->f32 {let v=self.data[self.i];self.i+=1;v}
    fn b(&mut self)->bool {self.f()!=0.}
    fn v(&mut self)->Vec3 {Vec3::new(self.f(),self.f(),self.f())}
    fn r(&mut self)->RotMat {RotMat{forward:self.v(),right:self.v(),up:self.v()}}
}
pub fn read_car(data:&[f32])->CarState {
    let mut r=Reader{data,i:0};let mut c=CarState::default();
    c.pos=r.v();c.rot_mat=r.r();c.vel=r.v();c.ang_vel=r.v();c.is_on_ground=r.b();
    c.wheels_with_contact=[r.b(),r.b(),r.b(),r.b()];c.has_jumped=r.b();c.has_double_jumped=r.b();c.has_flipped=r.b();c.flip_rel_torque=r.v();
    c.jump_time=r.f();c.flip_time=r.f();c.is_flipping=r.b();c.is_jumping=r.b();c.air_time=r.f();c.air_time_since_jump=r.f();c.boost=r.f();c.time_since_boosted=r.f();c.is_boosting=r.b();c.boosting_time=r.f();c.is_supersonic=r.b();c.supersonic_time=r.f();c.handbrake_val=r.f();c.is_auto_flipping=r.b();c.auto_flip_timer=r.f();c.auto_flip_torque_scale=r.f();
    c.world_contact.has_contact=r.b();c.world_contact.contact_normal=r.v();c.car_contact.other_car_id=r.f() as u32;c.car_contact.cooldown_timer=r.f();c.is_demoed=r.b();c.demo_respawn_timer=r.f();c.ball_hit_info.is_valid=r.b();
    c.ball_hit_info.relative_pos_on_ball=r.v();c.ball_hit_info.ball_pos=r.v();c.ball_hit_info.extra_hit_vel=r.v();c.ball_hit_info.tick_count_when_hit=r.f() as u64;c.ball_hit_info.tick_count_when_extra_impulse_applied=r.f() as u64;
    c.last_controls=CarControls{throttle:r.f(),steer:r.f(),pitch:r.f(),yaw:r.f(),roll:r.f(),jump:r.b(),boost:r.b(),handbrake:r.b()};assert_eq!(r.i,CAR_FLOATS);c
}
pub fn write_ball(out:&mut Vec<f32>,b:&BallState) {for v in [b.pos,b.rot_mat.forward,b.rot_mat.right,b.rot_mat.up,b.vel,b.ang_vel] {vec(out,v);}}
pub fn read_ball(data:&[f32])->BallState {let mut r=Reader{data,i:0};BallState{pos:r.v(),rot_mat:r.r(),vel:r.v(),ang_vel:r.v(),..Default::default()}}
