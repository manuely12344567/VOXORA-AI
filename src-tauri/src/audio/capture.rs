//! Capture audio système via WASAPI Loopback (Windows) — PHASE 2 (scaffold).
//!
//! ⚠️ NON COMPILÉ / NON TESTÉ dans le sandbox Linux agent.
//!    Valider avec `cargo build` + test de capture sur Windows 10/11.
//!
//! Principe cpal/WASAPI : on ouvre un *flux d'entrée* sur le *périphérique de
//! sortie* (render device). Le backend WASAPI de cpal ouvre alors ce device en
//! mode LOOPBACK et délivre le mixage système (et non le micro).
//! Aucun pilote virtuel (Stereo Mix / câble) requis.

use anyhow::{Context, Result};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, SampleFormat, Stream, StreamConfig};

/// Liste les périphériques de sortie (ceux dont on veut capter le loopback).
pub fn list_output_devices() -> Result<Vec<(String, Device)>> {
    let host = cpal::default_host();
    let mut out = Vec::new();
    for dev in host.output_devices().context("aucun périphérique de sortie")? {
        if let Ok(name) = dev.name() {
            out.push((name, dev));
        }
    }
    Ok(out)
}

/// Périphérique de sortie par défaut (loopback par défaut).
pub fn default_loopback_device() -> Result<Device> {
    cpal::default_host()
        .default_output_device()
        .context("aucun périphérique de sortie par défaut")
}

/// Démarre la capture loopback.
///
/// `device` = périphérique de sortie dont on veut le loopback.
/// `on_pcm` reçoit des échantillons f32 au format du mixage système
/// (généralement 48 kHz stéréo). Le resampling vers 16 kHz mono est fait en aval.
pub fn start_loopback<F>(device: &Device, on_pcm: F) -> Result<Stream>
where
    F: Fn(&[f32]) + Send + 'static,
{
    // Le loopback utilise la config d'entrée du device de sortie (mix format partagé).
    // cpal: sample_format est un champ PRIVÉ de SupportedStreamConfig -> méthode sample_format().
    let supported = device
        .default_input_config()
        .context("config d'entrée introuvable sur le device de sortie (loopback)")?;
    let sample_format = supported.sample_format();
    let config: StreamConfig = supported.into();

    let err_fn = |e: cpal::StreamError| tracing::error!("erreur flux loopback: {e}");

    let stream = match sample_format {
        SampleFormat::F32 => device.build_input_stream(
            &config,
            move |data: &[f32], _: &cpal::InputCallbackInfo| on_pcm(data),
            err_fn,
            None,
        ),
        SampleFormat::I16 => device.build_input_stream(
            &config,
            move |data: &[i16], _: &cpal::InputCallbackInfo| {
                let buf: Vec<f32> = data.iter().map(|s| *s as f32 / 32768.0).collect();
                on_pcm(&buf);
            },
            err_fn,
            None,
        ),
        SampleFormat::U16 => device.build_input_stream(
            &config,
            move |data: &[u16], _: &cpal::InputCallbackInfo| {
                let buf: Vec<f32> =
                    data.iter().map(|s| (*s as f32 - 32768.0) / 32768.0).collect();
                on_pcm(&buf);
            },
            err_fn,
            None,
        ),
        fmt => anyhow::bail!("format d'échantillon non géré pour loopback: {fmt:?}"),
    }?;

    stream
        .play()
        .context("impossible de démarrer le flux loopback")?;
    Ok(stream)
}
