//! VAD (Voice Activity Detection) — stub Phase 2.
//!
//! Phase 3 : brancher Silero VAD (sherpa-onnx) ou WebRTC VAD pour des décisions
//! robustes. Ici, détection basée sur l'énergie RMS pour valider le flux de
//! bout en bout (capture -> ring -> resample -> VAD -> événement).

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
}

impl EnergyVad {
    pub fn new(threshold: f32) -> Self {
        Self {
            threshold,
            in_speech: false,
        }
    }

    /// Alimente avec un chunk mono. Retourne un événement si changement d'état.
    pub fn process(&mut self, chunk: &[f32]) -> VadEvent {
        let n = chunk.len().max(1) as f32;
        let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / n).sqrt();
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
