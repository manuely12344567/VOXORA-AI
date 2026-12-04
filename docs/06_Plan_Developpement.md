# 06 — Plan de développement — VOXORA AI

Version 1.1 · 4 décembre 2026 · Phase 1 + révision ordonnancement

> **Changelog v1.1 (ordre utilisateur, 4 déc. 2026)** : l'ancienne directive
> « aucune phase UI avant le moteur validé » est **inversée**. L'utilisateur a
> exigé (1) des imports de modèles fonctionnels en priorité, puis (2) une
> **phase dédiée au front-end** pour un affichage réellement soigné (voir les
> captures de référence `docs/assets/reference-ui-*.png` et `docs/11`).
> L'interface n'est plus l'ultime étape : elle est la Phase 3, les contenus
> temps réel des moteurs y sont branchés au fil des Phases 4-7.
>
> Chaque phase produit un jalon livrable et un critère d'acceptation.

## Phase 1 — Recherche & architecture ✅
- [x] Étude ASR / MT / TTS, licences, benchmarks (02).
- [x] Architecture, pipeline, profils, risques (01, 04, 05, 07, 08).
- [x] Validation utilisateur des choix.
- Jalon : ce dossier `docs/`.

## Phase 2 — Prototype audio (Rust/Tauri, SANS IA) 🟡 (capture livrée, tests machine en cours)
- [x] `cpal` WASAPI Loopback : capture mix système48 kHz stéréo (branchée, CI verte).
- [x] Ring buffer, resample 16 kHz (staging rubato), VAD énergie → UI live.
- [ ] **Tests machine Windows** : 30 min stables, 0 drop, CPU < 5 % idle, anti-boucle R-01.
- [ ] VAD Silero (remplace l'énergie, Phase 3 du plan audio).
- [ ] Détection changement de périphérique, reprise sur perte.
- **Critère** : 30 min de capture stable, 0 drop audio, CPU < 5 % idle capture.

## Phase 3 — Interface premium (fondations) ⭐ NOUVELLE (priorité utilisateur)
- [ ] **Design system** : tokens, composants, shell (docs/11 — inspiré des captures `docs/assets/reference-ui-*.png`).
- [ ] Shell applicatif : sidebar (Session/Modèles/Performance/Réglages), topbar, grille Dashboard.
- [ ] **Model Manager complet** : import des 3 modèles (dossier) avec erreurs visibles, badges, SHA/licence — fonctionnel dès cette phase.
- [ ] Dashboard : cartes statistiques (capture, VAD, RAM/CPU), visualiseur d'onde temps réel.
- [ ] Performance Center : latence/budget affiché (données réelles dispo, le reste grisé « Phase 7 »).
- [ ] Live Studio : squelette avec états réels (« en attente de Phase 4 ») — **aucun bouton fictif** : tout ce qui n'est pas prêt est désactivé avec la raison affichée.
- [ ] Accessibilité AA, navigation clavier, rendu daltonien.
- **Critère** : app « magnifique » conforme à docs/11, imports des 3 modèles fonctionnels, 0 bouton fictif, 60 fps sur interactions courantes.

## Phase 4 — Reconnaissance vocale (ASR)
- [ ] Sidecar `voxora-asr` (sherpa-onnx), contrat gRPC (01 §3.4).
- [ ] Streaming Moonshine INT8 : partiels + finaux, `seq_id`.
- [ ] (QUALITY) Confirmation Parakeet sur segment fermé.
- [ ] Live Studio : sous-titres EN live réels (remplit le squelette Phase 3).
- **Critère** : WER EN < 9 % sur jeu de référence, 1ʳᵉ latence < 300 ms (BALANCED).

## Phase 5 — Traduction (MT)
- [ ] Sidecar `voxora-mt` (CTranslate2, opus-mt-en-fr INT8).
- [ ] Contexte glissant (mémoire 2 phrases + glossaire), cohérence pronoms.
- [ ] Mesure latence MT, annulation des partiels ; ligne traduite dans Live Studio.
- **Critère** : chrF++ > 0,55, P95 < 250 ms, fluidité note humaine ≥ 3,5/5.

## Phase 6 — Synthèse vocale (TTS)
- [ ] Sidecar `voxora-tts` (Piper ONNX), voix F (siwis) + M (tom/upmc).
- [ ] 1ʳᵉ restitution < 400 ms, RTF > 3, crossfade.
- [ ] Voice Studio : sélection/écoute des voix (remplit l'écran Phase 3).
- [ ] (QUALITY) Option Kokoro-82M derrière le même contrat.
- **Critère** : MOS ≥ 3,5, 0 coupure audio sur 100 segments.

## Phase 7 — Synchronisation & pipeline complet
- [ ] Orchestration Tokio : files bornées, priorités, annulation, reprise sidecars.
- [ ] Budget de latence E2E mesuré et affiché (Performance Center).
- [ ] 3 modes restitution : Doublage / Voix superposée / Sous-titres.
- [ ] Câble virtuel (doublage réel) en option, installé proprement.
- [ ] Capture ciblée par processus (Win 10 2004+).
- **Critère** : E2E BALANCED 1,5–2,8 s mesuré, jitter < 150 ms, 0 segments obsolètes lus.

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
| 2 | 2–3 sem (🟡 tests restants) | capture WASAPI stable |
| 3 | 3 sem | cohérence design + 0 bouton fictif |
| 4 | 2–3 sem | streaming ASR + partiels |
| 5 | 1,5 sem | cohérence contexte |
| 6 | 2 sem | naturalité TTS FR + licence |
| 7 | 3 sem | sync + budget latence |
| 8 | 2 sem | perf multiprofil |
| 9 | 2 sem | installateur + signature |

**Total indicatif : ~20–23 semaines** pour une v1 complète et stable (hors temps de validation des licences juridiques).

## Stratégie de test (continue)
- **Unitaires** : chaque module Rust (`cargo test`), parsing contrat, VAD, segmentation.
- **Intégration** : un sidecar factice (echo) pour tester l'orchestration sans IA.
- **Charge** : script de 2 h (03 harness) en CI Windows.
- **Non-régression latence** : le benchmark (03) bloque le merge si E2E dépasse +20 % du budget.
- **UI** : captures de non-régression visuelle + checklist docs/11 à chaque jalon Phase 3.
