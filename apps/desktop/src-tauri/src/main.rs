use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{atomic::{AtomicU64, Ordering}, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const DIAGNOSTIC_MAX_BYTES: u64 = 2 * 1024 * 1024;
const DIAGNOSTIC_MAX_LINES: usize = 300;
static DIAGNOSTIC_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static REQUEST_SEQUENCE: AtomicU64 = AtomicU64::new(1);

fn diagnostic_path() -> PathBuf {
    std::env::temp_dir().join("VOXORA-AI").join("model-manager.jsonl")
}

fn append_diagnostic(event: &str, details: Value) {
    let lock = DIAGNOSTIC_LOCK.get_or_init(|| Mutex::new(()));
    let Ok(_guard) = lock.lock() else { return; };
    let path = diagnostic_path();
    let Some(parent) = path.parent() else { return; };
    if fs::create_dir_all(parent).is_err() { return; }
    if fs::metadata(&path).map(|meta| meta.len() > DIAGNOSTIC_MAX_BYTES).unwrap_or(false) {
        let _ = fs::write(&path, b"");
    }
    let timestamp_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|duration| duration.as_millis()).unwrap_or_default();
    let record = json!({ "timestampUnixMs": timestamp_ms, "event": event, "details": details });
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{record}");
    }
}

fn request_details(request: &Value) -> Value {
    let command = request.get("command").and_then(Value::as_str).unwrap_or("unknown");
    let mut details = json!({ "command": command });
    for key in ["path", "audioPath", "adapterHint", "categoryHint", "language", "task"] {
        if let Some(value) = request.get(key) { details[key] = value.clone(); }
    }
    if let Some(text) = request.get("text").and_then(Value::as_str) {
        details["inputTextLength"] = json!(text.chars().count());
        // Do not record user text or audio contents in the temporary journal.
    }
    details
}

fn response_details(command: &str, result: &Value) -> Value {
    match command {
        "memory" => json!({ "totalBytes": result.get("totalBytes"), "availableBytes": result.get("availableBytes"), "loadedModels": result.get("loadedModels") }),
        "inspect" => json!({
            "engine": result.get("engine"), "architecture": result.get("architecture"),
            "category": result.get("category"), "status": result.get("status"),
            "totalBytes": result.get("totalBytes"), "fileCount": result.get("files").and_then(Value::as_array).map(Vec::len),
            "missingFiles": result.get("missingFiles"), "errors": result.get("errors"),
            "warnings": result.get("warnings"), "dependencies": result.get("dependencies"),
            "files": result.get("files").and_then(Value::as_array).map(|files| files.iter().map(|file| json!({
                "path": file.get("path"), "size": file.get("size"), "readable": file.get("readable"), "error": file.get("error")
            })).collect::<Vec<_>>())
        }),
        "load" => json!({
            "status": result.get("status"), "engine": result.get("engine"), "path": result.get("path"),
            "alreadyLoaded": result.get("alreadyLoaded"), "loadedModels": result.get("loadedModels"),
            "memory": result.get("memory")
        }),
        "process_dubbing_file" => json!({
            "status": result.get("status"), "timingsMs": result.get("timingsMs"),
            "transcriptionLength": result.pointer("/transcription/text").and_then(Value::as_str).map(str::len),
            "translatedLength": result.pointer("/translation/translatedText").and_then(Value::as_str).map(str::len),
            "speechDuration": result.pointer("/speech/duration"),
            "wavBase64Length": result.pointer("/speech/wavBase64").and_then(Value::as_str).map(str::len)
        }),
        "transcribe" => json!({ "status": result.get("status"), "language": result.get("language"),
            "duration": result.get("duration"), "segmentCount": result.get("segments").and_then(Value::as_array).map(Vec::len),
            "textLength": result.get("text").and_then(Value::as_str).map(str::len) }),
        "translate" => json!({ "status": result.get("status"), "engine": result.get("engine"),
            "sourceLength": result.get("sourceText").and_then(Value::as_str).map(str::len),
            "translatedLength": result.get("translatedText").and_then(Value::as_str).map(str::len) }),
        "synthesize" => json!({ "status": result.get("status"), "engine": result.get("engine"),
            "sampleRate": result.get("sampleRate"), "duration": result.get("duration"),
            "wavBase64Length": result.get("wavBase64").and_then(Value::as_str).map(str::len) }),
        _ => json!({ "status": result.get("status"), "engine": result.get("engine"), "path": result.get("path") }),
    }
}

struct PythonWorker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    stderr_thread: Option<JoinHandle<()>>,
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

        // Python's Windows console code page may differ from Rust's UTF-8 JSON protocol.
        command.env("PYTHONUTF8", "1").env("PYTHONIOENCODING", "utf-8");
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| {
                append_diagnostic("worker_start_failed", json!({ "error": error.to_string() }));
                format!("Impossible de démarrer le moteur local Python : {error}. Vérifiez l’installation du runtime VOXORA.")
            })?;
        let input = child.stdin.take().ok_or("Impossible d’ouvrir le canal d’entrée du moteur.")?;
        let stdout = child.stdout.take().ok_or("Impossible d’ouvrir le canal de sortie du moteur.")?;
        let stderr_thread = child.stderr.take().map(|stderr| std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines() {
                match line {
                    Ok(text) => append_diagnostic("python_stderr", json!({ "line": text })),
                    Err(error) => {
                        append_diagnostic("python_stderr_read_failed", json!({ "error": error.to_string() }));
                        break;
                    }
                }
            }
        }));
        append_diagnostic("worker_started", json!({ "pid": child.id() }));
        Ok(Self { child, input, output: BufReader::new(stdout), stderr_thread })
    }

    fn request(&mut self, request: Value) -> Result<Value, String> {
        let request_id = REQUEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let started_at = Instant::now();
        let command = request.get("command").and_then(Value::as_str).unwrap_or("unknown").to_string();
        append_diagnostic("worker_request_started", json!({ "requestId": request_id, "request": request_details(&request) }));
        let outcome = (|| -> Result<Value, String> {
            if let Some(status) = self.child.try_wait().map_err(|error| error.to_string())? {
                return Err(format!("Le processus moteur s’est arrêté (code {status})."));
            }
            serde_json::to_writer(&mut self.input, &request).map_err(|error| format!("Sérialisation de requête impossible : {error}"))?;
            self.input.write_all(b"\n").map_err(|error| format!("Échec d’envoi au moteur : {error}"))?;
            self.input.flush().map_err(|error| format!("Échec d’envoi au moteur : {error}"))?;
            let mut line = String::new();
            self.output.read_line(&mut line).map_err(|error| format!("Échec de lecture du moteur : {error}"))?;
            if line.is_empty() { return Err("Le moteur local a fermé son canal de réponse.".into()); }
            let response: Value = serde_json::from_str(&line).map_err(|error| format!("Réponse JSON invalide du moteur : {error}; longueur reçue : {} caractères.", line.chars().count()))?;
            if response.get("ok").and_then(Value::as_bool) == Some(false) {
                let error = response.get("error").and_then(Value::as_str).unwrap_or("Erreur du moteur IA.").to_string();
                return Err(format!("{} (type: {}, requestId: {})", error,
                    response.get("type").and_then(Value::as_str).unwrap_or("unknown"), request_id));
            }
            Ok(response.get("result").cloned().unwrap_or(response))
        })();
        match outcome {
            Ok(result) => {
                append_diagnostic("worker_request_completed", json!({ "requestId": request_id, "command": command, "durationMs": started_at.elapsed().as_millis(), "result": response_details(&command, &result) }));
                Ok(result)
            }
            Err(error) => {
                append_diagnostic("worker_request_failed", json!({ "requestId": request_id, "command": command, "durationMs": started_at.elapsed().as_millis(), "error": error }));
                Err(error)
            }
        }
    }
}

impl Drop for PythonWorker {
    fn drop(&mut self) {
        let _ = serde_json::to_writer(&mut self.input, &json!({ "command": "shutdown" }));
        let _ = self.input.write_all(b"\n");
        let _ = self.input.flush();
        let _ = self.child.kill();
        let _ = self.child.wait();
        if let Some(handle) = self.stderr_thread.take() { let _ = handle.join(); }
        append_diagnostic("worker_stopped", json!({}));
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
        append_diagnostic("path_validation_failed", json!({ "path": path, "error": "Le chemin doit être absolu et non vide." }));
        return Err("Le chemin du modèle doit être absolu et non vide.".into());
    }
    Ok(value)
}

fn safe_path_component(value: &str, fallback: &str) -> String {
    let cleaned: String = value.chars().filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.')).take(100).collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." { fallback.to_string() } else { cleaned }
}

fn copy_tree(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|error| format!("Impossible de créer {} : {error}", target.display()))?;
    let entries = fs::read_dir(source).map_err(|error| format!("Impossible de lire {} : {error}", source.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let destination = target.join(entry.file_name());
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if metadata.file_type().is_symlink() {
            return Err(format!("Copie refusée : le dossier contient un lien symbolique ({})", path.display()));
        }
        if metadata.is_dir() {
            copy_tree(&path, &destination)?;
        } else if metadata.is_file() {
            fs::copy(&path, &destination).map_err(|error| format!("Échec de copie de {} : {error}", path.display()))?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn copy_model_to_library(app: AppHandle, path: String, category: String, name: String) -> Result<String, String> {
    append_diagnostic("model_copy_requested", json!({ "sourcePath": path, "category": category, "name": name }));
    let source = validate_path(&path)?.to_path_buf();
    let source_metadata = fs::symlink_metadata(&source).map_err(|error| format!("Dossier source indisponible : {error}"))?;
    if !source_metadata.is_dir() || source_metadata.file_type().is_symlink() { return Err("Le dossier source doit être un dossier réel, non un lien symbolique.".into()); }
    let group = match category.as_str() {
        "ASR" => "ASR",
        "Translation" => "TRANSLATION",
        "TTS" => "TTS",
        "Voice Cloning" => "VOICE_CLONING",
        "VAD" => "VAD",
        "Other" => "OTHER",
        _ => "UNKNOWN",
    };
    let library = app.path().app_data_dir().map_err(|error| format!("Répertoire de données VOXORA inaccessible : {error}"))?.join("VOXORA-MODELS");
    if library.starts_with(&source) {
        return Err("Copie refusée : choisissez un dossier source extérieur à VOXORA-MODELS.".into());
    }
    let parent = library.join(group);
    fs::create_dir_all(&parent).map_err(|error| format!("Impossible de créer la bibliothèque : {error}"))?;
    let stem = safe_path_component(&name, "local-model");
    let mut target = parent.join(&stem);
    let mut suffix = 2;
    while target.exists() {
        target = parent.join(format!("{stem}-{suffix}"));
        suffix += 1;
    }
    match copy_tree(&source, &target) {
        Ok(()) => {
            append_diagnostic("model_copy_completed", json!({ "targetPath": target, "category": category, "name": name }));
            Ok(target.to_string_lossy().into_owned())
        }
        Err(error) => {
            let _ = fs::remove_dir_all(&target);
            append_diagnostic("model_copy_failed", json!({ "sourcePath": source, "targetPath": target, "error": error }));
            Err(error)
        }
    }
}

#[tauri::command]
async fn read_model_diagnostics() -> Result<Value, String> {
    let lock = DIAGNOSTIC_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().map_err(|_| "Verrou du journal temporaire indisponible.".to_string())?;
    let path = diagnostic_path();
    let content = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(format!("Impossible de lire le journal temporaire : {error}")),
    };
    let mut lines: Vec<&str> = content.lines().rev().take(DIAGNOSTIC_MAX_LINES).collect();
    lines.reverse();
    Ok(json!({ "path": path.to_string_lossy(), "entries": lines.join("\n"), "lineCount": lines.len(), "temporary": true }))
}

#[tauri::command]
async fn record_model_diagnostic(source: String, message: String) -> Result<(), String> {
    if source.len() > 80 || message.len() > 4000 {
        return Err("L’entrée de diagnostic dépasse la limite autorisée.".into());
    }
    append_diagnostic("frontend_error", json!({ "source": source, "message": message }));
    Ok(())
}

#[tauri::command]
async fn clear_model_diagnostics() -> Result<Value, String> {
    let path = diagnostic_path();
    {
        let lock = DIAGNOSTIC_LOCK.get_or_init(|| Mutex::new(()));
        let _guard = lock.lock().map_err(|_| "Verrou du journal temporaire indisponible.".to_string())?;
        let parent = path.parent().ok_or("Répertoire temporaire du journal invalide.")?;
        fs::create_dir_all(parent).map_err(|error| format!("Impossible de créer le répertoire du journal : {error}"))?;
        fs::write(&path, b"").map_err(|error| format!("Impossible d’effacer le journal temporaire : {error}"))?;
    }
    append_diagnostic("journal_cleared", json!({}));
    Ok(json!({ "path": path.to_string_lossy(), "cleared": true, "temporary": true }))
}

#[tauri::command]
async fn model_memory_status(app: AppHandle, service: State<'_, ModelService>) -> Result<Value, String> {
    service.with_worker(&app, |worker| worker.request(json!({ "command": "memory" })))
}

#[tauri::command]
async fn inspect_model_directory(app: AppHandle, service: State<'_, ModelService>, path: String, adapter_hint: Option<String>, category_hint: Option<String>) -> Result<Value, String> {
    validate_path(&path)?;
    service.with_worker(&app, |worker| worker.request(json!({ "command": "inspect", "path": path, "adapterHint": adapter_hint, "categoryHint": category_hint })))
}

#[tauri::command]
async fn load_model(app: AppHandle, service: State<'_, ModelService>, path: String, adapter_hint: Option<String>) -> Result<Value, String> {
    validate_path(&path)?;
    service.with_worker(&app, |worker| worker.request(json!({ "command": "load", "path": path, "adapterHint": adapter_hint })))
}

#[tauri::command]
async fn transcribe_model_audio(app: AppHandle, service: State<'_, ModelService>, audio_path: String, language: Option<String>) -> Result<Value, String> {
    validate_path(&audio_path)?;
    service.with_worker(&app, |worker| worker.request(json!({
        "command": "transcribe", "audioPath": audio_path, "language": language, "task": "transcribe"
    })))
}

#[tauri::command]
async fn translate_model_text(app: AppHandle, service: State<'_, ModelService>, text: String) -> Result<Value, String> {
    if text.trim().is_empty() {
        return Err("Saisissez un texte à traduire.".into());
    }
    if text.chars().count() > 1000 {
        return Err("Le texte de test est limité à 1000 caractères.".into());
    }
    service.with_worker(&app, |worker| worker.request(json!({
        "command": "translate", "text": text
    })))
}

#[tauri::command]
async fn synthesize_model_speech(app: AppHandle, service: State<'_, ModelService>, text: String) -> Result<Value, String> {
    if text.trim().is_empty() {
        return Err("Saisissez un texte à synthétiser.".into());
    }
    if text.chars().count() > 1000 {
        return Err("Le texte de test est limité à 1000 caractères.".into());
    }
    service.with_worker(&app, |worker| worker.request(json!({
        "command": "synthesize", "text": text
    })))
}

#[tauri::command]
async fn process_dubbing_file(app: AppHandle, service: State<'_, ModelService>, audio_path: String, language: Option<String>) -> Result<Value, String> {
    let audio = validate_path(&audio_path)?;
    let metadata = fs::metadata(audio).map_err(|error| format!("Fichier audio indisponible : {error}"))?;
    if metadata.len() > 30 * 1024 * 1024 {
        return Err("Pour ce premier test de chaîne, choisis un extrait audio de moins de 30 Mio.".into());
    }
    service.with_worker(&app, |worker| worker.request(json!({
        "command": "process_dubbing_file", "audioPath": audio_path, "language": language
    })))
}

#[tauri::command]
async fn unload_model(service: State<'_, ModelService>, path: Option<String>) -> Result<Value, String> {
    if let Some(path) = path.as_deref() { validate_path(path)?; }
    let mut slot = service.worker.lock().map_err(|_| "Verrou du gestionnaire de modèles indisponible.".to_string())?;
    let Some(worker) = slot.as_mut() else {
        return Ok(json!({ "status": "unloaded", "alreadyUnloaded": true, "loadedModels": [] }));
    };
    let unload_all = path.is_none();
    let result = worker.request(json!({ "command": "unload", "path": path }));
    if unload_all {
        // Drop the isolated worker only for the explicit unload-all action.
        slot.take();
    }
    result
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
    append_diagnostic("app_session_started", json!({ "pid": std::process::id() }));
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ModelService::default())
        .invoke_handler(tauri::generate_handler![
            receiver_health,
            set_original_mix,
            inspect_model_directory,
            model_memory_status,
            read_model_diagnostics,
            record_model_diagnostic,
            clear_model_diagnostics,
            copy_model_to_library,
            load_model,
            transcribe_model_audio,
            translate_model_text,
            synthesize_model_speech,
            process_dubbing_file,
            unload_model
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage de VOXORA AI");
}

fn main() {
    run();
}
