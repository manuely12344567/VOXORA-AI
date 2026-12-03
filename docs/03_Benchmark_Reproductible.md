# 03 — Benchmark reproductible — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

> **Règle d'or :** aucun modèle ne devient défaut sans avoir passé ce benchmark sur **au moins 3 profils CPU différents**. Les chiffres « vendor » du comparatif (02) ne valent que comme hypothèse de départ.

## 1. Objectif

Mesurer, sur de vrais CPUs et des données réalistes, les 9 métriques du cahier des charges :
RTF · temps de chargement · temps avant 1ʳᵉ transcription · temps de traduction · temps avant 1ʳᵉ restitution vocale · RAM max · CPU moyen · qualité ASR · qualité MT · fluidité TTS.

## 2. Matériel cible (3 profils minimaux)

| Profil | CPU (réel) | Cœurs | RAM | Disque libre | Windows |
|---|---|---|---|---|---|
| **ECO** | Intel N100 / Celeron N5105 (4 cœurs efficiency) | 4 | 8 Go | 20 Go | 10/11 64 bits |
| **BALANCED** | Intel i5-1135G7 / Ryzen 5 5500U | 8 (4P+4E) | 16 Go | 30 Go | 11 |
| **QUALITY** | Intel i7-12700K / Ryzen 7 5800X | 12–20 | 32 Go | 50 Go | 11 |

+ 1 machine « pire cas » : vieux i3-6100 2 cœurs / 4 Go (pour définir le plancher de viabilité).

## 3. Jeu de données (audio)

- **`eval_en_speech`** : 30 min concaténées, anglais parlé, couvrant :
  - YouTube news/talk (CNN, BBC, podcasts) — 10 min
  - Accents : US, UK, Inde, Nigeria, français-anglais, espagnol-anglais — 10 min
  - Bruit de fond : musique + rires en fond — 5 min
  - Speech technique (conférences) — 5 min
- **Génération** : extrait audio 48 kHz stéréo réel → ré-échantillonné 16 kHz mono (même chaîne que l'app) pour ASR.
- **Référence texte** : transcriptions manuelles ou VTT existants pour le calcul de WER/chrF.
- **Licence** : tout extrait sous licence libre (CC) ou généré synthétiquement (TTS + bruit) pour éviter tout problème de droits dans le repo public.

## 4. Harness (script unique, déterministe)

```
benchmarks/
├── harness.py            # orchestrateur: lance chaque moteur en mode CLI isolé
├── dataset/              # eval_en_speech.wav + references/
├── results/              # JSON + CSV par run
├── compare_runs.py       # agrège et génère le tableau comparatif
└── requirements.txt
```

- Chaque moteur testé **en processus isolé**, 1 seule fois (pas de warmup caché sauf pour le 1ᵉʳ chargement mesuré séparément).
- Threads fixés (`OMP_NUM_THREADS`, `CT2_THREADS`, `taskset`/affinity) pour reproductibilité.
- Les mesures temps passent par `time.perf_counter()` autour des bornes exactes (chunk PCM in → texte out).
- RAM : `psutil` (RSS max), CPU : `psutil.cpu_percent(interval=…)` lissé sur le run.
- **RTF = durée_audio_réelle / durée_traitement**. Un RTF < 1 = temps réel ; > 1 = trop lent.

## 5. Protocoles par maillon

### 5.1 ASR
- **Streaming (Moonshine/Parakeet Unified/Zipformer)** : on pousse des chunks de 200 ms (comme l'app) ; métriques = latence 1ʳᵉ transcription (tempsécoute→1ʳᵉ mot), WER sur final, % de segments révisés (provisoire≠confirmé), drops audio (ring buffer overflow).
- **Offline (Whisper/Parakeet TDT)** : fenêtres VAD 30 s ; métriques = temps total, WER, RAM.
- **Qualité** : WER (word-level), CER, et une note humaine sur 20 sur 30 phrases (fluidité, pas de mots fantômes).

### 5.2 MT (EN→FR)
- 500 phrases EN de référence (Tatoeba + news). Métriques : temps de traduction P50/P95, chrF++, BLEU, note humaine fluidité (0–5) sur 50 phrases YouTube réelles.
- Test du contexte glissant : 20 paires avec pronoms ambigus (« he/she ») pour vérifier la cohérence.

### 5.3 TTS (FR)
- 50 phrases FR (longueur 5–25 mots). Métriques : RTF (×), **latence premier audio** (texte→1ᵉʳ chunk PCM), MOS naturel (juges humains, 1–5), intelligibilité (taux de mots compris par relecture).

### 5.4 Pipeline end-to-end (le test qui décide)
- Même audio → chaîne complète ASR→MT→TTS en conditions réelles (PCM en, PCM fr out).
- **Métrique reine : latence totale** = horodatage parole EN (VAD start) → début de lecture voix FR.
- Objectif à mesurer (non garanti) : ECO < 4 s, BALANCED 1,5–2,8 s, QUALITY < 1,5 s.
- Mesure de la **fluidité** : % de segments lus sans coupure, écart type du décalage (jitter).

## 6. Tableau comparatif (format de sortie)

| Maillon | Modèle | Profil | RTF | 1ʳᵉ latence | RAM max | CPU% | Qualité (WER/BLEU/MOS) | Licence | Décision |
|---|---|---|---|---|---|---|---|---|---|
| ASR | Moonshine Small INT8 | BALANCED | ×0,18 | 165 ms | … | … | WER 7,8 | MIT | ✅ défaut |
| ASR | Parakeet 0.6B INT8 | BALANCED | ×0,03 | 320 ms | … | … | WER 7,0 | CC-BY | ✅ confirm |
| MT | opus-mt-en-fr INT8 | BALANCED | — | 100 ms | … | … | BLEU 40 | Apache | ✅ défaut |
| TTS | Piper siwis-medium | BALANCED | ×8,3 | 200 ms | … | … | MOS 3,8 | CC-BY | ✅ défaut |
| TTS | Kokoro-82M | BALANCED | ×0,93 | 1500 ms | … | … | MOS 4,4 | Apache | ⚠️ trop lent |
| **E2E** | Moonshine+opus+Piper | BALANCED | — | **~2,1 s** | … | … | — | — | ✅ cible |

*(Chiffres E2E en exemple à remplacer par le run réel.)*

## 7. Critères de décision (seuils)

- **ASR défaut** : RTF < 0,4 ET 1ʳᵉ latence < 300 ms ET WER < 9 % (anglais clair) ET MIT/CC-BY/Apache.
- **MT défaut** : chrF++ > 0,55 ET temps P95 < 250 ms ET licence commerciale OK.
- **TTS défaut** : RTF > 3 (donc largement temps réel) ET 1ʳᵉ latence < 400 ms ET MOS > 3,5.
- **Elimination** : tout modèle qui rate 2 seuils critiques → écarté comme défaut (peut rester en option).

## 8. Automatisation & reporting

- `python benchmarks/harness.py --profile balanced --engine all` produit `results/balanced_YYYYMMDD.json`.
- `compare_runs.py` génère un CSV + un fichier Markdown insérable dans ce document.
- CI (GitHub Actions, runner Windows) relance le benchmark à chaque changement de version de modèle ou de moteur → empêche une régression silencieuse de latence.
- Les runs sont publiés en artefact ; les chiffres « vendor » du 02 sont barrés dès qu'une mesure locale contredit.
