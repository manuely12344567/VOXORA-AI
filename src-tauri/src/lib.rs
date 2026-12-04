// VOXORA AI — point d'entrée Tauri (Phase 2 : capture système, pas d'IA).
//
// ⚠️ Compilé et buildé par la CI (Windows + Linux), MAIS capture non testée
//    runtime : le sandbox agent n'a aucun périphérique audio. Le test
//    (30 min stables, anti-boucle R-01) reste MANUEL sur Windows 10/11.

pub mod audio;
pub mod pipeline;
pub mod models;

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cpal::traits::DeviceTrait;
use tauri::{Emitter, Manager};

#[tauri::command]
fn ping() -> &'static str {
    "voxora-ai ok"
}

/// Stats partagées lock-free (lecture UI / écriture thread capture).
#[derive(Default)]
pub struct AudioStats {
    pub samples_16k: AtomicU64,
    pub dropped: AtomicU64,
    pub events: AtomicU64,
    pub rms_milli: AtomicU32,
    pub speaking: AtomicU32,
    pub rate_in: AtomicU32,
    pub channels: AtomicU32,
    pub device: Mutex<String>,
    pub error: Mutex<Option<String>>,
}

#[derive(serde::Serialize)]
pub struct AudioStatus {
    device: String,
    rate_in: u32,
    channels: u32,
    samples_16k: u64,
    dropped: u64,
    events: u64,
    rms: f32,
    speaking: bool,
    error: Option<String>,
}

#[tauri::command]
fn audio_status(stats: tauri::State<Arc<AudioStats>>) -> AudioStatus {
    AudioStatus {
        device: stats.device.lock().map(|s| s.clone()).unwrap_or_default(),
        rate_in: stats.rate_in.load(Ordering::Relaxed),
        channels: stats.channels.load(Ordering::Relaxed),
        samples_16k: stats.samples_16k.load(Ordering::Relaxed),
        dropped: stats.dropped.load(Ordering::Relaxed),
        events: stats.events.load(Ordering::Relaxed),
        rms: stats.rms_milli.load(Ordering::Relaxed) as f32 / 1000.0,
        speaking: stats.speaking.load(Ordering::Relaxed) == 1,
        error: stats.error.lock().ok().and_then(|e| e.clone()),
    }
}

#[derive(Clone, serde::Serialize)]
struct VadPayload {
    event: String,
    rms: f32,
    samples_16k: u64,
}

/// Thread capture : possède le Stream cpal (garde-le vivant) et consomme le ring.
fn run_capture(stats: Arc<AudioStats>, app: tauri::AppHandle) -> anyhow::Result<()> {
    let dev = audio::capture::default_loopback_device()?;
    let dev_name = dev.name().unwrap_or_else(|_| "inconnu".into());
    let supported = dev.default_input_config()?;
    let in_rate = supported.sample_rate().0;
    let channels = supported.channels() as usize;

    let mut resampler = audio::resample::Resampler16k::new(in_rate, 16_000, channels, 1600)?;
    let mut vad = audio::vad::EnergyVad::new(0.01);

    // Ring ~4 s de mix (ex. 48 kHz stéréo = 4*48000*2 f32).
    let capacity = (in_rate as usize) * 4 * channels.max(1);
    let audio::ring::AudioRing {
        mut producer,
        mut consumer,
    } = audio::ring::AudioRing::new(capacity);

    // Seul le thread audio (callback) pousse : Mutex non contended côté RT.
    // (Si le benchmark l'exige, remplacer par une structure lock-free — risque R.)
    let producer = Mutex::new(producer);
    let stats_cb = Arc::clone(&stats);

    // IMPORTANT : le Stream doit rester propriétaire de CE thread — si on le
    // drop, la capture s'arrête. Il vit dans la boucle ci-dessous (via _stream).
    let _stream = audio::capture::start_loopback(&dev, move |data: &[f32]| {
        let mut p = producer.lock().unwrap_or_else(|e| e.into_inner());
        for &s in data {
            if p.push(s).is_err() {
                stats_cb.dropped.fetch_add(1, Ordering::Relaxed);
            }
        }
    })?;

    *stats.device.lock().unwrap_or_else(|e| e.into_inner()) = dev_name.clone();
    stats.rate_in.store(in_rate, Ordering::Relaxed);
    stats.channels.store(channels as u32, Ordering::Relaxed);
    tracing::info!(
        "loopback démarré: {dev_name} {in_rate} Hz {channels} ch (mix système)"
    );

    let mut buf = vec![0f32; 8192];
    loop {
        let mut n = 0usize;
        while n < buf.len() {
            match consumer.pop() {
                Ok(s) => {
                    buf[n] = s;
                    n += 1;
                }
                Err(_) => break,
            }
        }
        if n == 0 {
            // Pas de données : on relâche le CPU (le Stream reste actif).
            std::thread::sleep(Duration::from_millis(5));
            continue;
        }

        let pcm16 = match resampler.push(&buf[..n]) {
            Ok(v) => v,
            Err(e) => return Err(e.context("resample 16 kHz")),
        };

        for frame in pcm16.chunks(512) {
            let ev = vad.process(frame);
            stats
                .samples_16k
                .fetch_add(frame.len() as u64, Ordering::Relaxed);
            stats
                .rms_milli
                .store((vad.last_rms() * 1000.0) as u32, Ordering::Relaxed);
            let speaking = matches!(
                ev,
                audio::vad::VadEvent::SpeechStart | audio::vad::VadEvent::Speech
            );
            stats
                .speaking
                .store(if speaking { 1 } else { 0 }, Ordering::Relaxed);
            match ev {
                audio::vad::VadEvent::SpeechStart | audio::vad::VadEvent::SpeechEnd => {
                    stats.events.fetch_add(1, Ordering::Relaxed);
                    let _ = app.emit(
                        "vad",
                        VadPayload {
                            event: match ev {
                                audio::vad::VadEvent::SpeechStart => "start".into(),
                                _ => "end".into(),
                            },
                            rms: vad.last_rms(),
                            samples_16k: stats.samples_16k.load(Ordering::Relaxed),
                        },
                    );
                }
                _ => {}
            }
        }
    }
}

pub fn run() {
    let _ = tracing_subscriber::fmt::try_init();

    tauri::Builder::default()
        // Nécessaire pour le dialogue « Importer un modèle ».
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            ping,
            audio_status,
            models::import_model,
            models::list_imported_models
        ])
        .setup(|app| {
            // PHASE 2 : capture WASAPI loopback active dès le lancement.
            let stats = Arc::new(AudioStats::default());
            app.manage(Arc::clone(&stats));
            let emitter = app.handle().clone();
            std::thread::spawn(move || {
                if let Err(e) = run_capture(stats.clone(), emitter) {
                    tracing::error!("capture arrêtée: {e:#}");
                    *stats.error.lock().unwrap_or_else(|e| e.into_inner()) =
                        Some(format!("{e:#}"));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur lancement VOXORA AI");
}
