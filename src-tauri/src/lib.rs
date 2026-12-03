// VOXORA AI — point d'entrée Tauri (Phase 2 : scaffold audio, pas d'IA).
//
// ⚠️ SCAFFOLD PHASE 2 — NON COMPILÉ / NON TESTÉ dans le sandbox Linux agent.
//    Valider avec `cargo build` (puis `cargo tauri dev`) sur Windows 10/11.
//    La capture WASAPI Loopback ne fonctionne que sous Windows.

pub mod audio;
pub mod pipeline;
pub mod models;

#[tauri::command]
fn ping() -> &'static str {
    "voxora-ai ok"
}

pub fn run() {
    // Logs vers stdout (+ fichier rotatif en Phase 5).
    let _ = tracing_subscriber::fmt::try_init();

    tauri::Builder::default()
        // Nécessaire pour le dialogue « Importer un modèle » (Phase 4+).
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            ping,
            models::import_model,
            models::list_imported_models
        ])
        .setup(|app| {
            // PHASE 2 (à activer après validation Windows) :
            //   let dev = audio::capture::default_loopback_device()?;
            //   let _stream = audio::capture::start_loopback(&dev, |pcm| { /* -> ring -> resample -> VAD */ })?;
            let _ = app;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur lancement VOXORA AI");
}
