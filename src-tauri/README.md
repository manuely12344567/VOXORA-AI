# src-tauri — Backend natif VOXORA AI (Rust + Tauri 2)

## État (Phase 2 en cours)
- **Frontend** : build Vite **vérifié** (`npm run build` OK, `dist/` généré).
- **Icônes** : `icons/icon.png` + `icons/icon.ico` (6 tailles) générées.
- **Rust** : **non compilé dans le sandbox agent (Linux sans cargo)**.
  La compilation est déléguée à la CI GitHub Actions :
  - job `windows-build` → `npx tauri build` (release **non signé**) + artefacts ;
  - job `linux-check` → `cargo check` rapide.
  → **Première action après mise en place du remote : pousser et attendre la CI** avant de dire « ça compile ».
- **Import manuel** : backend implémenté (`src/models/mod.rs`, commandes Tauri
  `import_model` / `list_imported_models`), frontend branché (boutons
  « Importer un fichier… / dossier… »). Non testé runtime (voir docs/10).
- **Cargo.lock** : absent (générable uniquement avec cargo) ; la CI le produira
  — le committer ensuite pour des builds reproductibles.

## Phase 2 — Prototype audio (sans IA)

Objectif de cette phase : **capturer le son système Windows en continu et de façon stable**, sans aucun moteur IA.

### Périmètre
- `audio/capture.rs` — capture WASAPI Loopback via `cpal` (aucun pilote virtuel requis).
- `audio/ring.rs` — ring buffer lock-free pour le chemin temps réel.
- `audio/resample.rs` — 48 kHz stéréo → 16 kHz mono (rubato).
- `audio/vad.rs` — VAD (stub énergie ; Silero en Phase 3).
- `pipeline/mod.rs` — file bornée async (Tokio) pour relier les étages.

### ⚠️ État
Ce scaffolding est **non compilé / non testé dans le sandbox Linux agent**. La capture WASAPI ne fonctionne que sous Windows.

### Pour tester (sur Windows 10/11)
```powershell
# depuis la racine du projet
npm install
cargo tauri dev
```
Puis, dans `src/tauri/src/lib.rs` (bloc `.setup`), activer :
```rust
let dev = audio::capture::default_loopback_device()?;
let _stream = audio::capture::start_loopback(&dev, |pcm| {
    // pcm -> ring -> resample -> VAD -> log d'événements
})?;
```

### Critères d'acceptation Phase 2 (à mesurer sur Windows)
- 30 min de capture stable, 0 drop audio.
- CPU < 5 % en capture idle.
- **Anti-boucle** : jouer en boucle un TTS FR 2 min → 0 segment re-transcrit comme anglais (voir `docs/04_Diagramme_Pipeline.md` §7).
- Reprise automatique si le périphérique change / est perdu.

### Notes licence
- `cpal`, `rubato`, `rtrb`, `tokio`, `tracing` : permissifs (MIT/Apache-2.0).
- Le moteur TTS Piper (GPL-3.0) reste un sidecar séparé (Phase 5), pas ici.
