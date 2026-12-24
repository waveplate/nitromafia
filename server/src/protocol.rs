use rocketsim_rs::sim::CarControls;

pub const INPUT_SIZE: usize = 32;
pub const SNAPSHOT_SIZE: usize = 310;

#[derive(Clone, Copy, Debug, Default)]
pub struct Input {
    pub sequence: u32,
    pub controls: CarControls,
}

impl Input {
    pub fn decode(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != INPUT_SIZE || &bytes[..4] != b"NMI1" || bytes[28] & !7 != 0 {
            return None;
        }
        let sequence = u32::from_le_bytes(bytes[4..8].try_into().ok()?);
        let mut axes = [0.; 5];
        for (i, axis) in axes.iter_mut().enumerate() {
            *axis = f32::from_le_bytes(bytes[8 + i * 4..12 + i * 4].try_into().ok()?);
            if !axis.is_finite() || axis.abs() > 1.0 {
                return None;
            }
        }
        Some(Self {
            sequence,
            controls: CarControls {
                throttle: axes[0],
                steer: axes[1],
                pitch: axes[2],
                yaw: axes[3],
                roll: axes[4],
                jump: bytes[28] & 1 != 0,
                boost: bytes[28] & 2 != 0,
                handbrake: bytes[28] & 4 != 0,
            },
        })
    }
}

pub fn is_newer(sequence: u32, previous: u32) -> bool {
    sequence != previous && sequence.wrapping_sub(previous) < (1 << 31)
}

pub fn put_f32(bytes: &mut Vec<u8>, value: f32) {
    bytes.extend_from_slice(&value.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_inputs_and_handles_sequence_wrap() {
        let mut packet = [0; INPUT_SIZE];
        packet[..4].copy_from_slice(b"NMI1");
        assert!(Input::decode(&packet).is_some());
        packet[8..12].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(Input::decode(&packet).is_none());
        packet[8..12].copy_from_slice(&2_f32.to_le_bytes());
        assert!(Input::decode(&packet).is_none());
        packet[8..12].copy_from_slice(&0_f32.to_le_bytes());
        packet[28] = 128;
        assert!(Input::decode(&packet).is_none());
        assert!(is_newer(0, u32::MAX));
        assert!(!is_newer(u32::MAX, 0));
        assert!(!is_newer(4, 4));
    }
}
