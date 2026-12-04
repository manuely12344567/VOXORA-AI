//! Model registry + import manuel (voir docs/10_Model_Import_Spec.md).
//!
//! ⚠️ Scaffold Phase 2/4 — NON COMPILÉ / NON TESTÉ (sandbox Linux).
//!    Valider avec `cargo build` sur Windows. La logique est 100 % locale :
//!    aucun réseau, aucun code exécuté depuis les poids importés.

use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// Entrée de modèle importée, persistée dans `imported_models.toml`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedModel {
    pub id: String,
    pub engine: String,
    #[serde(rename = "type")]
    pub kind: String, // asr | mt | tts
    pub local_path: String,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub license: String,
    #[serde(default = "default_true")]
    pub imported: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize, Deserialize)]
struct TomlImported {
    imported: Vec<ImportedModel>,
}

/// Requête venant du frontend (bouton « Importer un modèle »).
#[derive(Debug, Deserialize)]
pub struct ImportRequest {
    pub path: String,
    pub kind: String, // asr | mt | tts
    pub engine: String,
    pub sha256: Option<String>,
    pub license: Option<String>,
    pub copy_into_voxora: bool,
}

fn models_dir() -> PathBuf {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local).join("VOXORA").join("models")
    } else {
        PathBuf::from(".").join("models")
    }
}

fn imported_file() -> PathBuf {
    models_dir().join("imported_models.toml")
}

pub fn load_imported() -> Vec<ImportedModel> {
    let p = imported_file();
    match std::fs::read_to_string(&p) {
        Ok(s) => toml::from_str::<TomlImported>(&s)
            .map(|t| t.imported)
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

fn save_imported(list: &[ImportedModel]) -> Result<()> {
    let p = imported_file();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let s = toml::to_string_pretty(&TomlImported {
        imported: list.to_vec(),
    })
    .context("sérialisation imported_models.toml")?;
    std::fs::write(&p, s).context("écriture imported_models.toml")?;
    Ok(())
}

/// Vérifie que le format du fichier/dossier correspond au moteur choisi.
fn check_format(engine: &str, path: &Path) -> Result<()> {
    let files: Vec<PathBuf> = if path.is_dir() {
        std::fs::read_dir(path)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .collect()
    } else {
        vec![path.to_path_buf()]
    };
    let has_ext = |ext: &str| files.iter().any(|p| p.extension().map_or(false, |e| e == ext));
    let has_name = |name: &str| {
        files
            .iter()
            .any(|p| p.file_name().map_or(false, |n| n == name))
    };
    // Piper accepte soit config.json, soit le fichier frère <nom>.onnx.json
    // (c'est ce que livre rhasspy/piper-voices sur Hugging Face — corrigé après
    // vérification des liens de téléchargement réels).
    let has_onnx_json = files.iter().any(|p| {
        p.file_name()
            .map_or(false, |n| n.to_string_lossy().ends_with(".onnx.json"))
    });
    match engine {
        "piper" => {
            if !has_ext("onnx") || !(has_name("config.json") || has_onnx_json) {
                bail!("Piper : model.onnx + config.json (ou <nom>.onnx.json) requis");
            }
        }
        "ctranslate2" | "faster-whisper" => {
            if !has_ext("bin") {
                bail!("CTranslate2/Whisper : model.bin requis");
            }
        }
        "sherpa-onnx" => {
            if !has_ext("onnx") {
                bail!("sherpa-onnx : fichier(s) *.onnx requis");
            }
        }
        "kokoro" | "pocket-tts" => {
            if !has_ext("onnx") {
                bail!("{engine} : poids ONNX requis");
            }
        }
        _ => {} // moteur non reconnu : on laisse passer (import « brut »)
    }
    Ok(())
}

/// SHA-256 du fichier principal (le .onnx/.bin le plus lourd si dossier).
fn compute_sha256_of_primary(path: &Path) -> Result<String> {
    let target = if path.is_dir() {
        std::fs::read_dir(path)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.extension()
                    .map_or(false, |e| e == "onnx" || e == "bin" || e == "gguf")
            })
            .max_by_key(|p| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0))
            .ok_or_else(|| anyhow!("aucun poids (.onnx/.bin/.gguf) trouvé pour le hash"))?
    } else {
        path.to_path_buf()
    };
    let mut file = std::fs::File::open(&target).context("ouverture fichier pour hash")?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher).context("lecture fichier pour hash")?;
    let mut hex = String::new();
    for b in hasher.finalize() {
        hex.push_str(&format!("{b:02x}"));
    }
    Ok(hex)
}

fn id_from_path(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "imported".to_string())
}

fn copy_dir_or_file(src: &Path, dest: &Path) -> Result<()> {
    if src.is_dir() {
        copy_dir(src, dest)
    } else {
        std::fs::create_dir_all(dest.parent().unwrap_or(dest)).ok();
        std::fs::copy(src, dest).context("copie du fichier importé")?;
        Ok(())
    }
}

fn copy_dir(src: &Path, dest: &Path) -> Result<()> {
    std::fs::create_dir_all(dest).ok();
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let p = entry.path();
        let d = dest.join(entry.file_name());
        if p.is_dir() {
            copy_dir(&p, &d)?;
        } else {
            std::fs::copy(&p, &d).context("copie fichier (dossier)")?;
        }
    }
    Ok(())
}

/// Valide et enregistre un modèle importé par l'utilisateur.
pub fn validate_and_import(req: ImportRequest) -> Result<ImportedModel> {
    let path = PathBuf::from(&req.path);
    if !path.exists() {
        bail!("Le fichier/dossier sélectionné est introuvable ou illisible.");
    }

    check_format(&req.engine, &path)
        .context("Format non reconnu pour le moteur choisi")?;

    if let Some(ref sha) = req.sha256 {
        if !sha.is_empty() {
            let actual = compute_sha256_of_primary(&path)?;
            if actual.to_lowercase() != sha.to_lowercase() {
                bail!("Le SHA-256 ne correspond pas à celui fourni (fichier potentiellement altéré).");
            }
        }
    }

    let lic = req.license.clone().unwrap_or_default();
    if lic.to_uppercase().contains("NON-COMMERCIAL")
        || lic.to_uppercase().contains("CC-BY-NC")
        || lic.to_uppercase().contains("AGPL")
    {
        bail!("Licence incompatible avec l'usage prévu ({lic}). Import refusé.");
    }

    let final_path = if req.copy_into_voxora {
        let dest = models_dir().join(&req.engine).join(id_from_path(&path));
        copy_dir_or_file(&path, &dest)?;
        dest.to_string_lossy().into_owned()
    } else {
        req.path.clone()
    };

    let entry = ImportedModel {
        id: format!("{}-imported", req.engine),
        engine: req.engine.clone(),
        kind: req.kind.clone(),
        local_path: final_path,
        sha256: req.sha256.clone().unwrap_or_default(),
        license: lic,
        imported: true,
    };

    let mut list = load_imported();
    list.push(entry.clone());
    save_imported(&list)?;
    Ok(entry)
}

/// Commande Tauri : import manuel de modèle.
#[tauri::command]
pub fn import_model(req: ImportRequest) -> std::result::Result<ImportedModel, String> {
    // {e:#} = chaîne anyhow complète (contexte + cause ex. « model.bin requis »)
    // — e.to_string() seul n'affiche que le contexte de plus haut niveau.
    validate_and_import(req).map_err(|e| format!("{e:#}"))
}

/// Commande Tauri : liste les modèles importés.
#[tauri::command]
pub fn list_imported_models() -> Vec<ImportedModel> {
    load_imported()
}
