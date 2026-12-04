//! Resampling vers 16 kHz mono (rubato FftFixedOut) avec staging d'entrée.
//!
//! ⚠️ rubato en `FftFixedOut` exige des chunks d'entrée de taille FIXE
//! (`input_frames_next()`), alors que le callback WASAPI livre des buffers de
//! taille variable : on accumule dans un staging, puis on draine par chunks
//! exacts. Sans cela, `process()` échouerait au runtime (mauvais nombre de
//! frames).
//!
//! Choix chunk_out = 1600 : donne un nombre d'entrée entier pour 48 kHz→16 kHz
//! (4800) et 44,1 kHz→16 kHz (4410) — les deux mixes système courants.

use anyhow::Result;
use rubato::{FftFixedOut, Resampler};

pub struct Resampler16k {
    resampler: FftFixedOut<f32>,
    /// Mono déjà downmixé, en attente d'un chunk exact.
    staging: Vec<f32>,
    channels: usize,
}

impl Resampler16k {
    /// `channels` = canaux du mix système (1 ou 2). Sortie toujours mono 16 kHz.
    pub fn new(in_sr: u32, out_sr: u32, channels: usize, chunk_out: usize) -> Result<Self> {
        let resampler = FftFixedOut::new(in_sr as usize, out_sr as usize, chunk_out, 2, 1)?;
        Ok(Self {
            resampler,
            staging: Vec::new(),
            channels: channels.max(1),
        })
    }

    /// Alimente avec des échantillons entrelacés (1 ou 2 canaux).
    /// Retourne les échantillons 16 kHz mono disponibles (vide si insuffisant).
    pub fn push(&mut self, interleaved: &[f32]) -> Result<Vec<f32>> {
        if self.channels == 1 {
            self.staging.extend_from_slice(interleaved);
        } else {
            for frame in interleaved.chunks(self.channels) {
                let sum: f32 = frame.iter().sum();
                self.staging.push(sum / frame.len() as f32);
            }
        }

        let mut out = Vec::new();
        loop {
            let need = self.resampler.input_frames_next();
            if self.staging.len() < need {
                break;
            }
            let chunk: Vec<f32> = self.staging.drain(..need).collect();
            let waves = [chunk];
            let y = self.resampler.process(&waves, None)?;
            out.extend(y.into_iter().flatten());
        }
        Ok(out)
    }
}
