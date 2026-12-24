use std::{collections::VecDeque, time::{Duration, Instant}};
use serde_json::{Value, json};
use crate::Peer;

pub struct ConnectionHealth {
    samples: VecDeque<(Instant, u64, u64)>,
    previous_ping: Option<f64>,
    jitter: f64,
}

impl ConnectionHealth {
    pub fn new() -> Self {
        Self { samples: VecDeque::new(), previous_ping: None, jitter: 0. }
    }

    pub fn sample(&mut self, peer: &Peer, index: usize) -> Value {
        let now = Instant::now();
        let stats = peer.connection.quic_connection().stats();
        let ping = peer.connection.rtt().as_secs_f64() * 1000.;
        if let Some(previous) = self.previous_ping {
            self.jitter += ((ping - previous).abs() - self.jitter) * 0.25;
        }
        self.previous_ping = Some(ping);
        self.samples.push_back((now, stats.path.sent_packets, stats.path.lost_packets));
        while self.samples.len() > 1 && now.duration_since(self.samples[0].0) > Duration::from_secs(5) {
            self.samples.pop_front();
        }
        let (_, first_sent, first_lost) = self.samples[0];
        let sent = stats.path.sent_packets.saturating_sub(first_sent);
        let lost = stats.path.lost_packets.saturating_sub(first_lost);
        let loss = if sent > 0 { (lost as f64 / sent as f64 * 100.).min(100.) } else { 0. };
        let input_age = peer.input.lock().unwrap().updated.elapsed().as_millis().min(60_000) as u64;
        json!({
            "id":peer.player.id,"name":peer.player.name,"index":index,"team":index%2,
            "ping":ping.round(),"jitter":(self.jitter*10.).round()/10.,
            "loss":(loss*10.).round()/10.,"inputAge":input_age,
            "connected":peer.alive.load(std::sync::atomic::Ordering::Relaxed),
        })
    }
}
