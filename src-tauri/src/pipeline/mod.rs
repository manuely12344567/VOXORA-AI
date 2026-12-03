//! Orchestration minimale Phase 2 : file bornée async (Tokio) pour relier
//! capture -> resample -> VAD.
//!
//! L'orchestration complète (ASR/MT/TTS, annulation de tâches obsolètes,
//! synchronisation temporelle, reprise des sidecars) arrive en Phase 6.
//! Ici on valide juste le passage de PCM entre tâches sans blocage.

use tokio::sync::mpsc;

/// Bus audio asynchrone borné. Si le producteur déborde, le drop est géré
/// en amont (ring buffer RT), pas ici.
pub struct BoundedAudioBus {
    pub tx: mpsc::Sender<Vec<f32>>,
    pub rx: mpsc::Receiver<Vec<f32>>,
}

impl BoundedAudioBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, rx) = mpsc::channel(capacity);
        Self { tx, rx }
    }
}
