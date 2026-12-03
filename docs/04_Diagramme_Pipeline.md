# 04 — Diagramme du pipeline asynchrone — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

## 1. Vue d'ensemble (flux audio → texte → voix)

```
                    ┌──────────────────────── FENÊTRE TEMPS RÉEL ───────────────────────┐
                    │   Budget cible BALANCED : ~1,5–2,8 s (à mesurer, non garanti)       │
                    │                                                                        │

 [YouTube/App] ──► ⓪ WASAPI LOOPBACK (cpal/WASAPI)
                    │  48 kHz stéréo ─► ring buffer (rtrb, allocation-free)
                    ▼
 ① RESAMPLE + VAD (Silero ONNX)
                    │  décisions : SpeechStart / Speech / Silence
                    │  → flux 16 kHz mono f32 vers ASR
                    ▼
 ② STREAMING ASR (Moonshine INT8, sherpa-onnx)
                    │  envoie CHUNKS (200 ms) ──► sidecar ASR (gRPC StreamRecognize)
                    │  reçoit : partial (t_start,seq_id) puis final
                    ▼
 ③ SEGMENTATION + ÉTAT (Rust)
                    │  buffer glissant ; un segment = [partials…] → fermeture sur VAD end
                    │  seq_id incrémental ; version partielle puis finale
                    ▼
 ④ CONTEXT-AWARE MT (opus-mt-en-fr INT8, CTranslate2)
                    │  Texte final + mémoire 2 phrases + glossaire
                    │  → sidecar MT (gRPC Translate)
                    ▼
 ⑤ TTS (Piper ONNX, sidecar)
                    │  Texte FR → chunks PCM 22,05 kHz (gRPC Synthesize stream)
                    │  première restitution vocale mesurée ici
                    ▼
 ⑥ AUDIO OUTPUT (cpal playout)
                    │  jitter buffer 120 ms, crossfade 20 ms, ducking original (mode Doublage)
                    ▼
 [Haut-parleurs] ◄── Voix FR (+ original atténué selon mode)

                    │
   SEGMENTS CONFIRMÉS ──► ⑦ SUBTITLES (event → React) : Original | Traduit | t | état
                    │
   MÉTRIQUES ───────► Performance Center (CPU/RAM/latence/file/état moteurs)
```

## 2. Files bornées (bounded queues) et priorités

| File | Type | Capacité | Priorité | Comportement si plein |
|---|---|---|---|---|
| `q_capture` | `rtrb` (lock-free) | 4 s d'audio | — | **drop + compteur** (on perd du son plutôt que de bloquer le callback) |
| `q_asr_in` | mpsc | 32 chunks | FIFO | back-pressure vers resampler |
| `q_asr_out` | mpsc | 64 segments | partial < final | partial écrasé par final même seq_id |
| `q_mt_in` | mpsc | 32 segments | **final d'abord** | rejet du plus ancien si débordement |
| `q_tts_in` | mpsc | 32 textes | **final d'abord** | idem |
| `q_play` | ring | 120 ms | — | gestion du jitter |
| `q_ui` | mpsc | 256 events | — | coalescence des partiels |

## 3. Annulation des tâches obsolètes

Chaque segment porte `seq_id`. Le scheduler maintient `seq_id_last_spoken` :
- Dès qu'un segment `seq_id=N` est **fermé**, la tâche MT en cours pour les partiels de N est annulée (CancellationToken) — on ne traduit que la version finale.
- Dès qu'un segment `seq_id=N` est **prononcé** (TTS joué), toute tâche MT/TTS pour `seq_id < N` encore en vol est annulée.
- Si un segment partiel de N est remplacé par un final de N+1 (parole en avance), l'ancien est marqué `stale` et ignoré à la restitution.

## 4. Gestion du « provisoire → confirmé »

```
partial(N, "the weath…")  ──► UI : affiché en grisé, NON prononcé
partial(N, "the weather…") ──► UI : grisé, mis à jour
final(N,   "the weather today") ──► UI : vert, ENVOI MT + réservation TTS
                                   → si ASR confirme vite, on gagne ~200–500 ms
```

Mécanisme de « spéculation » : on lance la traduction du partial le plus fiable (confiance > 0,8) **avant** la fermeture du segment, mais on ne prononce que le résultat final. Si le final contredit le partial, le TTS déjà en cours est annulé (§3).

## 5. Budget de latence par étape (cible BALANCED, à mesurer)

| Étape | Latence ajoutée (cible) | Mode de mesure |
|---|---|---|
| ① Capture + resample | ~20 ms | VAD start → chunk ASR |
| ② ASR 1ʳᵉ transcription du segment | 150–350 ms | chunk in → partial fiable |
| ③ Segmentation | ~50 ms | fermeture VAD → final |
| ④ MT | 80–150 ms | texte in → texte out |
| ⑤ TTS 1ʳᵉ restitution | 180–400 ms | texte → 1ᵉʳ chunk PCM |
| ⑥ Playback (jitter + crossfade) | ~120 ms | chunk → haut-parler |
| **TOTAL** | **~0,6–1,1 s perçu avant 1ʳᵉ syllabe** | VAD start → 1ʳᵉ syllable FR |

*Note : « décalage vidéo » perçu = latence totale + durée du segment source. Pour un segment de 4 s, décalage ~5 s ; c'est le comportement normal d'un doublage sans câble virtuel. Le câble virtuel (R-03) réduit l'original en direct mais ne change pas ce décalage intrinsèque.*

## 6. Reprise automatique & tolérance aux pannes

- Sidecar ASR tombe → supervisor relance (backoff 1 s, 2 s, 4 s, max 3). Pendant l'absence : capture continue en mémoire tampon bornée (≤ 8 s), rejouée à la reprise.
- Sidecar MT tombe → fallback Argos (si dispo) ou message « traduction indisponible » en sous-titre, **jamais de crash**.
- Sidecar TTS tombe → bascule **mode Sous-titres uniquement** automatiquement, bandeau orange dans l'UI.
- Mémoire saturée détectée → supervisor refuse de charger un 2ᵉ modèle lourd, avertit l'utilisateur, reste sur ECO.

## 7. Anti-boucle audio (protection obligatoire)

```
Capture Loopback ──► CORRÉLATEUR :
   compare spectre du chunk capturé vs spectre du dernier chunk TTS émis
   si similarité > 0,85 ET même périphérique ──► REJET (c'est notre propre voix)
   + mute capture 250 ms après chaque émission TTS sur le même device
```

Test de non-régression Phase 2 : jouer en boucle un TTS FR pendant 2 min et vérifier que 0 segment est re-transcrit comme « anglais ».
