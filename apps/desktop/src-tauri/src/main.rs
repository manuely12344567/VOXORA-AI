#[tauri::command]
async fn receiver_health() -> Result<serde_json::Value, String> {
    let response = reqwest::get("http://127.0.0.1:8765/api/health")
        .await
        .map_err(|error| format!("Récepteur local inaccessible : {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Le récepteur a répondu avec le statut {}.", response.status()));
    }

    response
        .json::<serde_json::Value>()
        .await
        .map_err(|error| format!("Réponse du récepteur invalide : {error}"))
}

#[tauri::command]
async fn set_original_mix(original_volume: f32, original_muted: bool) -> Result<serde_json::Value, String> {
    if !original_volume.is_finite() || !(0.0..=1.0).contains(&original_volume) {
        return Err("Le volume original doit être compris entre 0 et 1.".into());
    }
    let response = reqwest::Client::new()
        .post("http://127.0.0.1:8765/api/mixer")
        .json(&serde_json::json!({
            "originalVolume": original_volume,
            "originalMuted": original_muted
        }))
        .send()
        .await
        .map_err(|error| format!("Impossible d’appliquer le mixage local : {error}"))?;
    if !response.status().is_success() {
        return Err(format!("Le récepteur a refusé le mixage ({}).", response.status()));
    }
    response.json::<serde_json::Value>().await.map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![receiver_health, set_original_mix])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage de VOXORA AI");
}

fn main() {
    run();
}
