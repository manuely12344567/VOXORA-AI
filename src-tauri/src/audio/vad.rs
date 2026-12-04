//! VAD (Voice Activity Detection) — Phase 2 : détection par énergie RMS.
//!
//! Phase 3 : brancher Silero VAD (sherpa-onnx) ou WebRTC VAD pour des décisions
//! robustes. Ici, l'énergie suffit pour valider le flux de bout en bout
//! (capture -> ring -> resample -> VAD -> événement UI).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VadEvent {
    SpeechStart,
    Speech,
    SpeechEnd,
    Silence,
}

pub struct EnergyVad {
    threshold: f32,
    in_speech: bool,
    last_rms: f32,
}

impl EnergyVad {
    /// `threshold` : RMS minimal pour considérer de la parole (0.01 ≈ -40 dBFS,
    /// à affiner par benchmark sur vraies captures — voir docs/04 §7).
    pub fn new(threshold: f32) -> Self {
        Self {
            threshold,
            in_speech: false,
            last_rms: 0.0,
        }
    }

    /// Dernier RMS mesuré (pour stats UI).
    pub fn last_rms(&self) -> f32 {
        self.last_rms
    }

    /// Alimente avec un chunk mono. Retourne un événement si changement d'état.
    pub fn process(&mut self, chunk: &[f32]) -> VadEvent {
        let n = chunk.len().max(1) as f32;
        let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / n).sqrt();
        self.last_rms = rms;
        if rms > self.threshold {
            if !self.in_speech {
                self.in_speech = true;
                VadEvent::SpeechStart
            } else {
                VadEvent::Speech
            }
        } else if self.in_speech {
            self.in_speech = false;
            VadEvent::SpeechEnd
        } else {
            VadEvent::Silence
        }
    }
}
