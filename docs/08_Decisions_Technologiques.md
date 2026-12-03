# 08 — Décisions technologiques (ADR) — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

> Chaque décision : **contexte → décision → alternatives rejetées → conséquences**. Toute décision est réversible via le contrat gRPC (01 §3.4) sans réécriture de l'app.

## ADR-01 — Runtime IA : sherpa-onnx + CTranslate2 + Piper (pas un seul framework)
- **Contexte** : besoin de 3 familles de modèles optimisés CPU, chacun ayant son écosystème mature.
- **Décision** : ASR via sherpa-onnx (ONNX Runtime), MT via CTranslate2 INT8, TTS via Piper ONNX. Chacun isolé en sidecar, derrière gRPC.
- **Alternatives rejetées** : (a) tout en ONNX Runtime seul — MT MarianNT n'a pas d'export ONNX mature ; (b) tout en PyTorch — trop lourd RAM/CPU pour le chemin critique ; (c) tout en llama.cpp/GGUF — pas adapté à MarianNT/Moonshine de façon uniforme.
- **Conséquences** : 3 runtimes à packager, mais chaque moteur remplaçable indépendamment.

## ADR-02 — ASR défaut : Moonshine v2 Streaming Small (MIT), pas Whisper
- **Contexte** : exigence de résultats provisoires + confirmés en continu, sur CPU.
- **Décision** : Moonshine Small INT8 comme moteur streaming principal. Parakeet 0.6B INT8 en confirmation (QUALITY/BALANCED). Whisper en fallback multilingue uniquement.
- **Alternatives rejetées** : Whisper (fenêtres 30 s, pas de partiels fiables, latence = durée phrase) ; Zipformer 20M (WER trop élevé seul) ; Vosk (précision faible sur accents).
- **Conséquences** : meilleure réactivité, mais Moonshine moins robuste aux accents → compensé par Parakeet. **Moonshine non-anglais = licence NC** → on reste EN d'abord.

## ADR-03 — MT défaut : opus-mt-en-fr (MarianMT) INT8, pas NLLB
- **Contexte** : EN→FR spécialisé, CPU, licence commerciale.
- **Décision** : Helsinki-NLP opus-mt-en-fr via CTranslate2 INT8 (~85 Mo, ~100 ms, Apache-2.0/CC-BY).
- **Alternatives rejetées** : NLLB-200 distilled 600M (CC-BY-NC ⚠️ non commercial, 600 Mo) ; M2M-100 (NC, plus lourd, pas de gain) ; Argos (runtime plus lent).
- **Conséquences** : traduction dédiée plus rapide et légale en commerce ; cohérence contexte gérée en post-traitement (pas nativement).

## ADR-04 — TTS défaut : Piper, pas Kokoro (malgré sa naturalité)
- **Contexte** : voix FR naturelle MAIS temps réel sur CPU modeste.
- **Décision** : Piper siwis-medium (F) / tom-medium (M) en défaut (RTF ×8, ~200 ms). Kokoro-82M en **option QUALITY** (RTF ×0,9 → trop lent sur CPU modeste). Pocket-TTS en veille.
- **Alternatives rejetées comme défaut** : Kokoro (×0,91 sur 2 cœurs, inutilisable en temps réel sur CPU faible) ; eSpeak (trop robotique) ; Coqui XTTS (lourd, licence fragile).
- **Conséquences** : naturalité « bonne » mais pas « excellente » par défaut ; Kokoro proposé quand ≥ 8 cœurs. **Vigilance licence Piper GPL-3.0 + voix tom AGPL** (R-04).

## ADR-05 — Desktop : Tauri 2, pas Electron
- **Contexte** : app Windows légère, CPU/RAM limités, installateur propre.
- **Décision** : Tauri 2 (Rust core + WebView2) + React/TS/Tailwind.
- **Alternatives rejetées** : Electron (RAM ~150 Mo+ au repos, binaire > 100 Mo, aucun avantage audio).
- **Conséquences** : moins de « batteries incluses » UI que React-Native/Electron, mais Tauri 2 + plugin system-audio + cpal couvrent le besoin.

## ADR-06 — Capture : WASAPI Loopback via `cpal`, pas pilote virtuel/Stereo Mix
- **Contexte** : capture son système sans micro, sans install de driver tiers.
- **Décision** : `cpal` 0.16+ WASAPI loopback sur device de sortie. Plus tard `AUDIOCLIENT_PROCESS_LOOPBACK` pour capture ciblée processus.
- **Alternatives rejetées** : Stereo Mix (dépend du driver, souvent désactivé) ; VB-Audio Cable obligatoire (lourds, install admin) ; micro (capture la pièce, pas la vidéo).
- **Conséquences** : aucun driver tiers au 1ᵉʳ lancement ; mais doublage *réel* impossible sans câble virtuel optionnel (R-03).

## ADR-07 — Communication inter-processus : gRPC local + token, pas IPC Tauri direct
- **Contexte** : sidecars IA isolés, sécurisés, remplaçables.
- **Décision** : gRPC sur 127.0.0.1 (token aléatoire par lancement) ; contrat protobuf stable. Alternative Windows Named Pipe ACL.
- **Alternatives rejetées** : stdin/stdout JSON (pas de streaming bidi propre, parsing fragile) ; Tauri event bridge direct (couple l'UI aux moteurs).
- **Conséquences** : Rust core ne connaît que PCM/texte ; moteurs swappables sans toucher l'UI.

## ADR-08 — Séparation des moteurs IA : 3 sidecars max, supervisés par Rust
- **Contexte** : éviter la multiplication de processus (directive cahier des charges).
- **Décision** : ASR (Rust natif sherpa FFI ou sidecar), MT (Python), TTS (binaire/Python). Supervisor Rust avec heartbeat + relance.
- **Alternatives rejetées** : un sidecar par modèle (explosion de processus) ; tout dans le process Tauri (couplage, crash globaux).
- **Conséquences** : isolation fault + remplaçabilité ; packaging Python léger (uv/PyInstaller).

## ADR-09 — Anti-boucle : loopback only + corrélation spectrale + mute post-TTS
- **Contexte** : la voix FR ne doit jamais être re-traduite.
- **Décision** : jamais micro+HP sans AEC ; corrélateur TTS↔capture ; mute 250 ms après émission.
- **Conséquences** : test non-régression obligatoire (04 §7) ; exclude tout mode « micro pour mieux capter » par défaut.

## ADR-10 — Hors-ligne & confidentialité by design
- **Contexte** : aucune API cloud obligatoire, aucune collecte audio.
- **Décision** : chemin temps réel 100 % local ; téléchargement modèles une fois (SHA-256 + licence) ; historique opt-in chiffré DPAPI ; aucune télémétrie.
- **Conséquences** : architecture prête pour service cloud *optionnel* futur, jamais requis.

---
*Toute ADR peut être réouverte si le benchmark (03) contredit ses hypothèses de latence/qualité. Le benchmark est l'arbitre final, pas la popularité d'un modèle.*
