use rocketsim_rs::sim::Arena;

pub struct BoostPickup {
    pub car: u32,
    pub big: bool,
}

pub struct BoostPickupTracker {
    cooldown: [f32; 34],
    big: [bool; 34],
}

impl BoostPickupTracker {
    pub fn new(arena: &Arena) -> Self {
        let mut tracker = Self { cooldown: [0.; 34], big: [false; 34] };
        for index in 0..34 {
            tracker.big[index] = arena.get_pad_config(index).is_big;
        }
        tracker.reset(arena);
        tracker
    }

    pub fn reset(&mut self, arena: &Arena) {
        for index in 0..34 {
            self.cooldown[index] = arena.get_pad_state(index).cooldown;
        }
    }

    pub fn collect(&mut self, arena: &Arena) -> Vec<BoostPickup> {
        let mut pickups = Vec::new();
        for index in 0..34 {
            let pad = arena.get_pad_state(index);
            if !pad.is_active && pad.cooldown > self.cooldown[index] + 0.1 {
                pickups.push(BoostPickup { car: pad.prev_locked_car_id, big: self.big[index] });
            }
            self.cooldown[index] = pad.cooldown;
        }
        pickups
    }
}
