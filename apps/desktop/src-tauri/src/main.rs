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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![receiver_health])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage de VOXORA AI");
}

fn main() {
    run();
}
