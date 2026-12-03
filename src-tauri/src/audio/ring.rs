//! Ring buffer lock-free pour l'audio temps réel (RT).
//! Allocation-free dans le callback : on pousse des f32 depuis le flux audio,
//! le consommateur (resample/VAD) lit côté autre thread.

use rtrb::{PopError, PushError, RingBuffer};

pub struct AudioRing {
    pub producer: rtrb::Producer<f32>,
    pub consumer: rtrb::Consumer<f32>,
}

impl AudioRing {
    /// `capacity_samples` ≈ quelques secondes à 48 kHz (ex. 4 * 48000).
    pub fn new(capacity_samples: usize) -> Self {
        let (producer, consumer) = RingBuffer::new(capacity_samples);
        Self { producer, consumer }
    }

    /// Pousse un slice depuis le callback audio. Retourne le nombre d'échantillons
    /// **perdus** (ring plein) — on préfère perdre du son plutôt que de bloquer le RT.
    pub fn push_slice(&mut self, data: &[f32]) -> usize {
        let mut dropped = 0usize;
        for &s in data {
            if self.producer.push(s).is_err() {
                dropped += 1;
            }
        }
        dropped
    }

    /// Lit jusqu'à `max` échantillons dans `out`. Retourne le nombre lus.
    pub fn pop_into(&mut self, out: &mut [f32]) -> Result<usize, PopError> {
        let mut n = 0;
        for slot in out.iter_mut() {
            match self.consumer.pop() {
                Ok(s) => {
                    *slot = s;
                    n += 1;
                }
                Err(PopError::Empty) => break,
            }
        }
        Ok(n)
    }
}
