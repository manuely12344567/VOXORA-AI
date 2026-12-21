use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

struct PythonWorker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl PythonWorker {
    fn start(app: &AppHandle) -> Result<Self, String> {
        let mut command = if let Some(executable) = packaged_engine_path(app) {
            let mut command = Command::new(executable);
            command.arg("--worker");
            command
        } else {
            let script = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../../../model_engine/voxora_engine.py");
            if !script.is_file() {
                return Err("Le moteur local VOXORA est introuvable. Réinstallez l’application ou restaurez son composant moteur.".into());
            }
            let python = std::env::var_os("VOXORA_PYTHON").unwrap_or_else(|| {
                if cfg!(windows) { "python".into() } else { "python3".into() }
            });
            let mut command = Command::new(python);
            command.arg(script).arg("--worker");
            command
        };

        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Impossible de démarrer le moteur local Python : {error}. Vérifiez l’installation du runtime VOXORA.") )?;
        let input = child.stdin.take().ok_or("Impossible d’ouvrir le canal d’entrée du moteur.")?;
        let stdout = child.stdout.take().ok_or("Impossible d’ouvrir le canal de sortie du moteur.")?;
        Ok(Self { child, input, output: BufReader::new(stdout) })
    }

    fn request(&mut self, request: Value) -> Result<Value, String> {
        if let Some(status) = self.child.try_wait().map_err(|error| error.to_string())? {
            return Err(format!("Le processus moteur s’est arrêté (code {status})."));
        }
        serde_json::to_writer(&mut self.input, &request).map_err(|error| error.to_string())?;
        self.input.write_all(b"\n").map_err(|error| format!("Échec d’envoi au moteur : {error}"))?;
        self.input.flush().map_err(|error| error.to_string())?;
        let mut line = String::new();
        self.output.read_line(&mut line).map_err(|error| format!("Échec de lecture du moteur : {error}"))?;
        if line.is_empty() {
            return Err("Le moteur local a fermé son canal de réponse.".into());
        }
        let response: Value = serde_json::from_str(&line).map_err(|error| format!("Réponse invalide du moteur : {error}"))?;
        if response.get("ok").and_then(Value::as_bool) == Some(false) {
            return Err(response.get("error").and_then(Value::as_str).unwrap_or("Erreur du moteur IA.").to_string());
        }
        Ok(response.get("result").cloned().unwrap_or(response))
    }
}

impl Drop for PythonWorker {
    fn drop(&mut self) {
        let _ = serde_json::to_writer(&mut self.input, &json!({ "command": "shutdown" }));
        let _ = self.input.write_all(b"\n");
        let _ = self.input.flush();
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
struct ModelService {
    worker: Mutex<Option<PythonWorker>>,
}

impl ModelService {
    fn with_worker<T>(&self, app: &AppHandle, action: impl FnOnce(&mut PythonWorker) -> Result<T, String>) -> Result<T, String> {
        let mut slot = self.worker.lock().map_err(|_| "Verrou du gestionnaire de modèles indisponible.".to_string())?;
        if slot.is_none() {
            *slot = Some(PythonWorker::start(app)?);
        }
        action(slot.as_mut().expect("worker initialized"))
    }
}

fn packaged_engine_path(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("voxora-engine.exe"));
        candidates.push(resource_dir.join("binaries/voxora-engine.exe"));
    }
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join("voxora-engine.exe"));
            candidates.push(parent.join("resources/voxora-engine.exe"));
        }
    }
    candidates.into_iter().find(|path| path.is_file())
}

fn validate_path(path: &str) -> Result<&Path, String> {
    let value = Path::new(path);
    if path.trim().is_empty() || !value.is_absolute() {
        return Err("Le chemin du modèle doit être absolu et non vide.".into());
    }
    Ok(value)
}

#[tauri::command]
async fn inspect_model_directory(app: AppHandle, service: State<'_, ModelService>, path: String) -> Result<Value, String> {
    validate_path(&path)?;
    service.with_worker(&app, |worker| worker.request(json!({ "command": "inspect", "path": path })))
}

#[tauri::command]
async fn load_model(app: AppHandle, service: State<'_, ModelService>, path: String) -> Result<Value, String> {
    validate_path(&path)?;
    let result = service.with_worker(&app, |worker| worker.request(json!({ "command": "load", "path": path })));
    if result.is_err() {
        if let Ok(mut slot) = service.worker.lock() { slot.take(); }
    }
    result
}

#[tauri::command]
async fn transcribe_model_audio(app: AppHandle, service: State<'_, ModelService>, audio_path: String, language: Option<String>) -> Result<Value, String> {
    validate_path(&audio_path)?;
    let result = service.with_worker(&app, |worker| worker.request(json!({
        "command": "transcribe", "audioPath": audio_path, "language": language, "task": "transcribe"
    })));
    if result.is_err() {
        if let Ok(mut slot) = service.worker.lock() { slot.take(); }
    }
    result
}

#[tauri::command]
async fn synthesize_model_speech(app: AppHandle, service: State<'_, ModelService>, text: String) -> Result<Value, String> {
    if text.trim().is_empty() {
        return Err("Saisissez un texte à synthétiser.".into());
    }
    if text.chars().count() > 1000 {
        return Err("Le texte de test est limité à 1000 caractères.".into());
    }
    let result = service.with_worker(&app, |worker| worker.request(json!({
        "command": "synthesize", "text": text
    })));
    if result.is_err() {
        if let Ok(mut slot) = service.worker.lock() { slot.take(); }
    }
    result
}

#[tauri::command]
async fn unload_model(service: State<'_, ModelService>) -> Result<Value, String> {
    let mut slot = service.worker.lock().map_err(|_| "Verrou du gestionnaire de modèles indisponible.".to_string())?;
    if let Some(mut worker) = slot.take() {
        // End the isolated process after releasing the model so its native allocations
        // are returned to the OS instead of lingering in a long-lived Python heap.
        let result = worker.request(json!({ "command": "unload" }));
        drop(worker);
        result
    } else {
        Ok(json!({ "status": "unloaded", "alreadyUnloaded": true }))
    }
}

#[tauri::command]
async fn receiver_health() -> Result<Value, String> {
    let response = reqwest::get("http://127.0.0.1:8765/api/health")
        .await
        .map_err(|error| format!("Récepteur local inaccessible : {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Le récepteur a répondu avec le statut {}.", response.status()));
    }

    response.json::<Value>().await.map_err(|error| format!("Réponse du récepteur invalide : {error}"))
}

#[tauri::command]
async fn set_original_mix(original_volume: f32, original_muted: bool) -> Result<Value, String> {
    if !original_volume.is_finite() || !(0.0..=1.0).contains(&original_volume) {
        return Err("Le volume original doit être compris entre 0 et 1.".into());
    }
    let response = reqwest::Client::new()
        .post("http://127.0.0.1:8765/api/mixer")
        .json(&json!({ "originalVolume": original_volume, "originalMuted": original_muted }))
        .send()
        .await
        .map_err(|error| format!("Impossible d’appliquer le mixage local : {error}"))?;
    if !response.status().is_success() {
        return Err(format!("Le récepteur a refusé le mixage ({}).", response.status()));
    }
    response.json::<Value>().await.map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ModelService::default())
        .invoke_handler(tauri::generate_handler![
            receiver_health,
            set_original_mix,
            inspect_model_directory,
            load_model,
            transcribe_model_audio,
            synthesize_model_speech,
            unload_model
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage de VOXORA AI");
}

fn main() {
    run();
}
