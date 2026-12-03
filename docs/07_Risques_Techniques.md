# 07 — Risques techniques — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

| ID | Risque | Gravité | Probabilité | Mitigation | Phase |
|---|---|---|---|---|---|
| **R-01** | **Boucle audio (feedback)** : la voix FR re-capturée comme anglais | Critique | Moyenne | Loopback only (jamais micro+HP sans AEC) ; corrélateur spectral TTS↔capture ; mute 250 ms post-TTS ; test non-régression 2 min (04 §7) | 2 |
| **R-02** | **Latence > 3 s** sur CPU modeste, casse l'illusion de doublage | Critique | Élevée | Moonshine streaming + MarianMT léger + Piper rapide ; budget latence strict ; rejet des segments obsolètes (04 §3) ; jamais Kokoro en défaut | 3–6 |
| **R-03** | **Doublage réel impossible** sans câble virtuel (on ne peut pas atténuer l'original si tout sort du même device) | Élevée | Élevée | Mode Voix superposée (réduit original de −12 dB) par défaut ; Mode Sous-titres toujours dispo ; Câble virtuel optionnel installé proprement (NSIS custom) ; jamais promettre le doublage « parfait » | 6 |
| **R-04** | **Licence TTS (GPL-3.0 Piper, AGPLv3 voix tom)** contamine la distribution | Élevée | Moyenne | Exécuter Piper comme **processus séparé non modifié** (agrégation) ; page licences + offre de code source ; voix tom remplacée par upmc si audit bloque ; Kokoro (Apache) / Pocket (MIT) comme échappatoires | 5 |
| **R-05** | **NLLB CC-BY-NC** utilisé par erreur dans une version commerciale | Élevée | Faible | NLLB **jamais bundlé** par défaut ; avertissement licence bloquant dans Model Manager ; gardé en option non-commerciale explicite | 4 |
| **R-06** | **Moonshine non-anglais = licence non-commerciale** si on étend la source | Moyenne | Faible | EN→FR d'abord (Moonshine EN = MIT) ; extension multilingue via Whisper/Parakeet (MIT/CC-BY), jamais Moonshine non-EN | 3 |
| **R-07** | **Saturation RAM** si plusieurs modèles lourds chargés | Élevée | Moyenne | Un seul ASR+MT+voix à la fois ; supervisor refuse le 2ᵉ lourd si RAM < seuil ; bascule ECO silencieuse (05 §2) | 5–6 |
| **R-08** | **Capture WASAPI instable** (périphérique exclusif, RDP, session non interactive) | Moyenne | Moyenne | Fallback capture ciblée processus ; puis micro+AEC ; puis import fichier ; consentement explicite (05 §5) | 2 |
| **R-09** | **Dérive de précision ASR** sur accents (Inde, Nigeria, FR-anglais) | Moyenne | Élevée | Confirmation Parakeet (WER ~7 %) compense ; benchmark accents dans 03 ; ajustement VAD | 3 |
| **R-10** | **Traduction mot-à-mot / incohérente** (pronoms, contexte) | Moyenne | Moyenne | Contexte glissant (mémoire 2 phrases) + glossaire + LLM local optionnel QUALITY ; jamais traduire segment isolé sans lien | 4 |
| **R-11** | **Coupures audio TTS** (jitter, crossfade mal calibré) | Moyenne | Moyenne | Jitter buffer 120 ms ; crossfade 20 ms ; vitesse bornée ; reprise sur underflow | 5–6 |
| **R-12** | **Sidecar crash** (Python MT/TTS) coupe la chaîne | Élevée | Faible | Supervisor relance (backoff) ; buffer capture borné rejoué ; dégradation propre (Sous-titres si TTS) | 6 |
| **R-13** | **Téléchargement modèle corrompu / malveillant** | Élevée | Faible | SHA-256 obligatoire avant extraction ; URLs officielles uniquement ; TLS ; vérification licence affichée | 1 (Model Manager) |
| **R-14** | **Confidentialité** : fuite audio/transcription (télémétrie, log) | Élevée | Faible | Aucun appel réseau en chemin temps réel ; buffers zeroisés ; historique opt-in chiffré DPAPI ; aucune collecte par défaut | 1–9 |
| **R-15** | **Régression latence** silencieuse après MAJ modèle | Moyenne | Moyenne | CI Windows relance le benchmark (03) ; merge bloqué si +20 % budget | 8 |
| **R-16** | **Performance UI** qui dégrade l'audio (FS chez React) | Moyenne | Moyenne | Traitement audio hors thread UI ; throttle events UI (coalescence) ; jamais d'anim coûteuse pendant le run | 7 |
| **R-17** | **Signature de code** absente → SmartScreen bloque l'install | Moyenne | Élevée | Certificat code-signing (budget) ; installateur NSIS signé ; documentation contournement | 9 |
| **R-18** | **PyTorch/Kokoro trop lourd** sature un CPU 4 cœurs | Moyenne | Élevée | Kokoro QUALITY uniquement, gated sur ≥ 8 cœurs + 16 Go ; sinon masqué dans l'UI | 5 |

## Matrice de criticité

- **Rouges (bloquant la v1)** : R-01, R-02, R-03, R-04, R-07, R-12, R-13, R-14.
- **Oranges (surveillées)** : R-05, R-08, R-09, R-10, R-11, R-17.
- **Jaunes (qualité)** : R-06, R-15, R-16, R-18.

> Tout risque rouge doit avoir sa mitigation validée **avant** la fin de la Phase 2 (audio) et Phase 5 (TTS/licence). Aucune release sans cela.
