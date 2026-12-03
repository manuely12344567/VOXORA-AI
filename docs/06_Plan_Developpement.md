# 06 — Plan de développement — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

> Chaque phase produit un jalon livrable et un critère d'acceptation. **Aucune phase UI ne commence avant que le moteur audio/pipeline ne soit validé** (directive fondamentale du cahier des charges).

## Phase 1 — Recherche & architecture ✅ (ce livrable)
- [x] Étude ASR / MT / TTS, licences, benchmarks (02).
- [x] Architecture, pipeline, profils, risques (01, 04, 05, 07, 08).
- [ ] **Validation utilisateur des choix** (point d'arrêt).
- Jalon : ce dossier `docs/`.

## Phase 2 — Prototype audio (Rust/Tauri, SANS IA)
- [ ] `cpal` WASAPI Loopback : sélection périphérique, capture 48 kHz stéréo continue.
- [ ] Ring buffer lock-free, resample 16 kHz, VAD Silero branché (sortie événements seulement).
- [ ] Anti-boucle : test 2 min TTS en boucle → 0 re-transcription.
- [ ] Playback de test (bruit rose) + ducking simulé.
- [ ] Détection changement de périphérique, reprise sur perte.
- **Critère** : 30 min de capture stable, 0 drop audio, CPU < 5 % idle capture.

## Phase 3 — Reconnaissance vocale (ASR)
- [ ] Sidecar `voxora-asr` (sherpa-onnx), contrat gRPC (01 §3.4).
- [ ] Streaming Moonshine Small INT8 : partiels + finaux, `seq_id`.
- [ ] (QUALITY) Confirmation Parakeet sur segment fermé.
- [ ] UI minimale : sous-titres EN live (grille Dashboard + Live Studio allégé).
- **Critère** : WER EN < 9 % sur jeu de référence, 1ʳᵉ latence < 300 ms (BALANCED).

## Phase 4 — Traduction (MT)
- [ ] Sidecar `voxora-mt` (CTranslate2, opus-mt-en-fr INT8).
- [ ] Contexte glissant (mémoire 2 phrases + glossaire), cohérence pronoms.
- [ ] Mesure latence MT, annulation des partiels.
- **Critère** : chrF++ > 0,55, P95 < 250 ms, fluidité note humaine ≥ 3,5/5.

## Phase 5 — Synthèse vocale (TTS)
- [ ] Sidecar `voxora-tts` (Piper ONNX), voix F (siwis) + M (tom/upmc).
- [ ] 1ʳᵉ restitution < 400 ms, RTF > 3, crossfade.
- [ ] (QUALITY) Option Kokoro-82M derrière le même contrat.
- [ ] Anti-accélération destructive (vitesse bornée 0,9–1,1×).
- **Critère** : MOS ≥ 3,5, 0 coupure audio sur 100 segments.

## Phase 6 — Synchronisation & pipeline complet
- [ ] Orchestration Tokio : files bornées, priorités, annulation, reprise sidecars.
- [ ] Budget de latence E2E mesuré et affiché (Performance Center).
- [ ] 3 modes restitution : Doublage / Voix superposée / Sous-titres.
- [ ] Câble virtuel (doublage réel) en option, installé proprement.
- [ ] Capture ciblée par processus (Win 10 2004+).
- **Critère** : E2E BALANCED 1,5–2,8 s mesuré, jitter < 150 ms, 0 segments obsolètes lus.

## Phase 7 — Interface premium (6 écrans)
- [ ] Dashboard, Live Translation Studio, Voice Studio, Model Manager, Performance Center, Settings (09_Specification_UI_UX).
- [ ] Identité visuelle (dark, cyan/violet, minimaliste) inspirée des captures fournies.
- [ ] Accessibilité AA, navigation clavier, daltonien.
- **Critère** : les 6 écrans fonctionnels, 0 bouton fictif, flux temps réel visible.

## Phase 8 — Optimisation
- [ ] Benchmark sur 3 profils CPU (03). Ajustement des profils ECO/BALANCED/QUALITY.
- [ ] Affinement VAD, seuils anti-boucle, ducking.
- [ ] Charge : 2 h de run, suivi fuite mémoire (0 croissance > 50 Mo/h).
- **Critère** : respect des seuils du benchmark, aucune régression E2E.

## Phase 9 — Packaging & livraison
- [ ] Installateur Windows (NSIS/MSI via Tauri), signature de code.
- [ ] Téléchargement modèles post-install, SHA-256 + licence.
- [ ] Guide installation, Guide utilisateur, Rapport de performances, Docs techniques.
- **Critère** : install sur machine propre (VM Win 11 vierge) → 1er lancement ECO auto, doublage fonctionnel hors-ligne.

## Jalons & estimation (ordres de grandeur)

| Phase | Durée estimée | Risque majeur |
|---|---|---|
| 2 | 2–3 sem | capture WASAPI stable |
| 3 | 2–3 sem | streaming ASR + partiels |
| 4 | 1,5 sem | cohérence contexte |
| 5 | 2 sem | naturalité TTS FR + licence |
| 6 | 3 sem | sync + budget latence |
| 7 | 4 sem | cohérence UI/UX |
| 8 | 2 sem | perf multiprofil |
| 9 | 2 sem | installateur + signature |

**Total indicatif : ~20–22 semaines** pour une v1 complète et stable (hors temps de validation des licences juridiques).

## Stratégie de test (continue)
- **Unitaires** : chaque module Rust (`cargo test`), parsing contrat, VAD, segmentation.
- **Intégration** : un sidecar factice (echo) pour tester l'orchestration sans IA.
- **Charge** : script de 2 h (03 harness) en CI Windows.
- **Non-régression latence** : le benchmark (03) bloque le merge si E2E dépasse +20 % du budget.
