//! Resampling 48 kHz (mix système) -> 16 kHz mono f32, via rubato (sinc).
//!
//! ⚠️ SCAFFOLD PHASE 2 — non testé. À valider/affiner sur Windows
//! (gestion multi-canaux, planification temporelle, chunk sizes).

use anyhow::Result;
use rubato::{FftFixedOut, Resampler};

pub struct Resampler16k {
    resampler: FftFixedOut<f32>,
}

impl Resampler16k {
    /// rubato 0.14.1 : `FftFixedOut::new(in, out, chunk_size_out, sub_chunks, nbr_channels)`
    /// n'accepte PAS de paramètres sinc (utilise les défauts internes).
    /// 1 canal car on downmixe en mono avant resampling.
    pub fn new(in_sr: u32, out_sr: u32, chunk_frames: usize) -> Result<Self> {
        let resampler = FftFixedOut::new(in_sr as usize, out_sr as usize, chunk_frames, 2, 1)?;
        Ok(Self { resampler })
    }

    /// `stereo` = échantillons entrelacés L/R (mix système).
    /// Downmix mono + resample 16 kHz. Retourne le PCM 16 kHz mono.
    pub fn process_stereo_to_mono_16k(&mut self, stereo: &[f32]) -> Result<Vec<f32>> {
        let mono: Vec<f32> = stereo
            .chunks(2)
            .map(|c| if c.len() == 2 { (c[0] + c[1]) * 0.5 } else { c[0] })
            .collect();
        let waves = vec![mono];
        let out = self.resampler.process(&waves, None)?;
        Ok(out.into_iter().flatten().collect())
    }
}
