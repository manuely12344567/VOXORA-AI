# 01 — Document d'architecture technique — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

## 1. Principes

1. **Séparation stricte** UI / capture / orchestration / moteurs IA. Aucun moteur IA dans le processus Tauri.
2. **Aucune chaîne bloquante.** Tout passe par des files bornées avec priorité et annulation.
3. **Chaque moteur est remplaçable** derrière une interface stable (trait d'abstraction Rust + contrat gRPC/protobuf).
4. **CPU d'abord.** Aucune dépendance GPU obligatoire. DirectML/CUDA = accélération optionnelle, jamais requise.
5. **Hors-ligne après installation.** Aucun appel réseau dans le chemin temps réel.
6. **Pas de multiplication de processus.** 3 sidecars IA maximum, supervisés par Rust.

## 2. Vue d'ensemble

```
┌─────────────────────────────────────────────────────────────────┐
│  Tauri 2 App (Rust core + WebView React/TS)                     │
│                                                                 │
│  ┌──────────────┐   ┌──────────────┐   ┌────────────────────┐  │
│  │ React UI     │◄─►│ Rust Core    │◄─►│ Audio Engine (Rust)│  │
│  │ 6 écrans     │IPC│ orchestration│   │ cpal / WASAPI      │  │
│  │ Tailwind     │   │ files, VAD,  │   │ resample, mix,     │  │
│  └──────────────┘   │ sync, logs   │   │ ducking, playback  │  │
│                     └──────┬───────┘   └────────────────────┘  │
└────────────────────────────┼────────────────────────────────────┘
                             │ gRPC local (127.0.0.1, token) / 
                             │ Named Pipe Windows (ACL utilisateur)
        ┌────────────────────┼────────────────────┐
        ▼                    ▼                    ▼
 ┌─────────────┐      ┌─────────────┐      ┌─────────────┐
 │ voxora-asr  │      │ voxora-mt   │      │ voxora-tts  │
 │ sherpa-onnx │      │ CTranslate2 │      │ Piper ONNX  │
 │ Moonshine / │      │ MarianMT    │      │ (Kokoro opt)│
 │ Parakeet    │      │ EN→FR INT8  │      │ FR voices   │
 └─────────────┘      └─────────────┘      └─────────────┘
        │                    │                    │
        └────── modèles ONNX / CT2 téléchargés, vérifiés SHA-256,
                stockés %LOCALAPPDATA%\VOXORA\models (jamais dans l'installateur)
```

### Pourquoi des sidecars Python pour MT/TTS, natif pour ASR ?

- **ASR (sherpa-onnx)** : le runtime est C++ (ONNX Runtime) avec API C. On l'appelle depuis Rust via FFI (`sherpa-onnx` crate / `ort`) ou via un petit sidecar Rust. Avantage : latence de streaming minimale, pas de Python dans le chemin critique, un seul binaire à signer.
- **MT (CTranslate2)** : l'écosystème mature est Python (`ctranslate2`, `sentencepiece`). Un sidecar Python `voxora-mt` expose gRPC. Coût : ~150 Mo de runtime Python embarqué (PyInstaller / `uv` venv packagé) — acceptable, isolé, remplaçable.
- **TTS (Piper)** : Piper est un binaire ONNX autonome. On peut l'exécuter comme **processus séparé** (ce qui isole aussi sa licence GPL — voir 07_Risques) ou via `piper-phonemize` + ONNX Runtime dans le sidecar TTS. Kokoro (PyTorch) reste un sidecar optionnel QUALITY.

**Règle :** le Rust core ne connaît jamais les formats de modèles. Il envoie de l'audio PCM 16 kHz mono et reçoit du texte horodaté ; il envoie du texte et reçoit du PCM 22,05/24 kHz.

## 3. Composants détaillés

### 3.1 Frontend — React + TypeScript + Tailwind + Framer Motion
- 6 écrans (voir 09_Specification_UI_UX) : Dashboard, Live Translation Studio, Voice Studio, AI Model Manager, Performance Center, Settings.
- Communication avec Rust uniquement via **Tauri Commands** (invoke) + **Events** (streaming sous-titres, niveaux audio, métriques). Jamais d'appel direct aux sidecars depuis le WebView.
- État global : Zustand. Graphiques temps réel : canvas léger (pas de lib lourde), inspiré de la capture Aetheria (courbes cyan/violet sur fond sombre).
- Accessibilité : contrastes AA, navigation clavier, mode daltonien pour les indicateurs d'état.

### 3.2 Rust Core — orchestration
- **Runtime** : Tokio multi-thread. Un task par étage du pipeline, reliés par `tokio::sync::mpsc` bornés (capacité configurable, défaut 32 segments).
- **Supervision** : `voxora-supervisor` lance, surveille (heartbeat gRPC 1 Hz), relance les sidecars (backoff exponentiel, max 3 tentatives), et dégrade proprement (ex. TTS en échec → mode Sous-titres seul, jamais de crash).
- **Horloge unique** : `AudioClock` (échantillons capturés depuis le démarrage). Tout segment porte `t_start`, `t_end`, `seq_id`. C'est la référence de synchronisation A/V.
- **Annulation** : chaque segment a un `seq_id` incrémental. Si un segment provisoire est remplacé par un segment confirmé, les tâches MT/TTS en cours sur l'ancien `seq_id` reçoivent un token d'annulation (CancellationToken) et sont abandonnées.
- **Logs** : `tracing` + `tracing-subscriber`, fichier rotatif `%LOCALAPPDATA%\VOXORA\logs`, niveaux DEBUG/INFO/WARN. Aucune donnée audio persistée par défaut.

### 3.3 Audio Engine (Rust)
| Fonction | Implémentation | Notes |
|---|---|---|
| Capture système | `cpal` 0.16+ — WASAPI Loopback (`AUDCLNT_STREAMFLAGS_LOOPBACK`) sur le périphérique de sortie par défaut ou sélectionné | Aucun driver virtuel requis. Voir 04_Pipeline § capture |
| Capture ciblée (option) | WASAPI `AUDIOCLIENT_PROCESS_LOOPBACK` (Win 10 2004+) via `windows` crate | Phase 6+, si le besoin YouTube-only se confirme |
| Resampling | `rubato` (sinc) 48 kHz stéréo → 16 kHz mono f32 | Fait **hors** callback temps réel, dans un thread dédié |
| Callback temps réel | Allocation-free, lock-free : copie dans ring buffer `rtrb`, compteur de drops atomique | Jamais d'allocation, jamais de log dans le callback |
| VAD | Silero VAD ONNX (via sherpa-onnx) ou WebRTC VAD — seuils réglables | Sortie : événements `SpeechStart / SpeechEnd / Silence` |
| Playback TTS | `cpal` stream de sortie, buffer de jitter 120 ms, crossfade 20 ms entre segments | Vitesse 0,9–1,1× max (jamais d'accélération destructive) |
| Ducking (mode Doublage) | Si **VOXORA Virtual Cable** installé : la vidéo passe par le câble, VOXORA atténue l'original de −18 dB sous la voix FR | Sans câble virtuel : doublage vrai impossible (voir 07_Risques R-03) |
| Anti-boucle | Capture = loopback uniquement (jamais le micro + haut-parleurs en même temps sans AEC) ; corrélation spectrale TTS↔capture pour rejeter l'écho ; mute de la capture pendant les 200 ms suivant un segment TTS si même périphérique | Test obligatoire Phase 2 |

### 3.4 Contrats inter-processus (gRPC)

```protobuf
// voxora.proto — extrait
service AsrService {
  rpc StreamRecognize(stream AsrRequest) returns (stream AsrResponse);
  rpc Health(HealthRequest) returns (HealthResponse);
}
message AsrRequest { bytes pcm16k_mono = 1; int64 seq_id = 2; bool is_final_chunk = 3; }
message AsrResponse {
  string text = 1; bool is_partial = 2; int64 t_start_ms = 3; int64 t_end_ms = 4;
  float confidence = 5; string engine = 6; // "moonshine-small" | "parakeet-v3"
}
service MtService { rpc Translate(MtRequest) returns (MtResponse); }
service TtsService { rpc Synthesize(TtsRequest) returns (stream TtsChunk); }
```

- Transport : **gRPC sur 127.0.0.1 port éphémère** avec token d'authentification généré à chaque lancement (évite tout accès par un autre processus local). Alternative Windows : Named Pipe ACL — à trancher en Phase 2 selon la signature de code.
- Streaming bidirectionnel pour ASR/TTS (chunks PCM), unary pour MT (texte court).
- Timeouts : ASR 2 s, MT 500 ms, TTS premier chunk 1 s — au-delà, le segment est abandonné et marqué `dropped_stale`.

## 4. Gestion des modèles (Model Manager)

- Registre statique `models.toml` (+ `imported_models.toml` généré) : id, moteur, taille, SHA-256, licence, URL officielle (Hugging Face / GitHub Releases sherpa-onnx), RAM requise, profils compatibles, et désormais `source` (`official` | `local-import`) + `imported`.
- **Téléchargement automatique** : reprise partielle, vérification SHA-256 **avant** extraction, licence affichée et acceptée par l'utilisateur (bloquant pour NLLB CC-BY-NC).
- **Import manuel (nouveau)** : l'utilisateur peut fournir ses propres poids (téléchargés depuis n'importe quelle source fiable) via le bouton « Importer un modèle » du Model Manager. Le modèle importé reçoit `imported = true` + `local_path` et est **jamais re-téléchargé**. VOXORA vérifie quand même, si fourni, le SHA-256 et la licence, et refuse un format non reconnu pour le moteur choisi. Voir `docs/10_Model_Import_Spec.md`.
- Stockage : `%LOCALAPPDATA%\VOXORA\models\<engine>\<model>\` (ou le `local_path` fourni pour un import). Jamais de chargement simultané de tous les modèles : le Rust core charge **un seul ASR + un seul MT + une seule voix TTS** à la fois (voir 05_Profils).
- Mise à jour : vérification de version au démarrage (optionnel, désactivable, hors-ligne par défaut). Les imports ne sont jamais écrasés par une MAJ du registre de base.

## 5. Sécurité & confidentialité

- Aucune transmission audio/texte hors de la machine. Aucune télémétrie par défaut.
- Buffers audio effacés après traitement (`zeroize`).
- Historique de transcription : opt-in, chiffré au repos (DPAPI Windows), export manuel uniquement.
- Téléchargements uniquement depuis les URLs officielles du registre, TLS 1.2+, SHA-256 obligatoire.

## 6. Arborescence du dépôt (cible)

```
voxora-ai/
├── src-tauri/                  # Rust core + Tauri
│   ├── src/
│   │   ├── audio/              # capture, resample, playback, vad
│   │   ├── pipeline/           # orchestration, files, sync, scheduler
│   │   ├── engines/            # clients gRPC ASR/MT/TTS, supervisor
│   │   ├── models/             # registre, téléchargement, vérification
│   │   └── main.rs
│   └── Cargo.toml
├── src/                        # React frontend
├── sidecars/
│   ├── voxora-mt/              # Python CTranslate2
│   └── voxora-tts/             # Python / binaire Piper (+ Kokoro opt.)
├── proto/voxora.proto
├── models.toml                 # registre des modèles
├── benchmarks/                 # harness reproductible (voir 03)
└── docs/
```

## 7. Alternatives écartées (résumé — détail en 08_ADR)

- **Electron** : rejeté (RAM + taille, pas d'avantage audio). Tauri 2 suffit.
- **Tout-Python** : rejeté (latence de capture, GC, distribution Windows fragile).
- **Tout-Rust avec `ort` pour MT** : possible à terme, mais CTranslate2 Python est plus mature pour MarianMT aujourd'hui. Le contrat gRPC rend la migration possible sans toucher l'UI.
- **API cloud (DeepL, OpenAI, ElevenLabs)** : rejetées comme dépendance obligatoire. Architecture prête pour un service cloud *optionnel* futur, jamais requis.
