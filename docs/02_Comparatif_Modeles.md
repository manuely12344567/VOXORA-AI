# 02 — Comparatif détaillé des modèles — VOXORA AI

Version 1.0 · 3 décembre 2026 · Phase 1

> Méthode : chaque chiffre indique **machine + méthode**. Les chiffres « vendor » (éditeur du modèle) sont marqués 🏷️ et doivent être re-mesurés par notre benchmark (03) avant décision finale. Les licences sont celles des **poids**, pas seulement du code.

---

## 1. Reconnaissance vocale (ASR) — anglais parlé, en continu, CPU

### 1.1 Candidats étudiés

| Moteur / modèle | Type | Streaming réel ? | Taille INT8 | Licence poids | WER anglais (référence) | Latence / RTF CPU | Verdict |
|---|---|---|---|---|---|---|---|
| **Moonshine v2 Streaming Small 123M** (Moonshine AI, via sherpa-onnx) | Encodeur sliding-window, 80 ms lookahead | **Oui** — provisoires + confirmés | ~140–250 Mo | **MIT** | 7,84 % (8 jeux, papier 🏷️) ; Medium 6,65 % | 148 ms (M3) / 165 ms (Linux x86) 🏷️ ; 18 % CPU | ✅ **Défaut BALANCED** |
| **Moonshine v2 Streaming Medium 245M** | idem, plus grand | Oui | ~250–300 Mo | MIT | 6,65 % 🏷️ | 258 ms (M3) / 269 ms (x86) 🏷️ | ✅ Option QUALITY streaming |
| **Moonshine v2 Tiny 34M** | idem, minuscule | Oui | ~50 Mo | MIT | 12,01 % 🏷️ | 50 ms 🏷️ | ⚠️ ECO extrême, WER trop élevé pour YouTube |
| **Parakeet TDT 0.6B v2/v3** (NVIDIA, via sherpa-onnx) | FastConformer TDT, **offline par phrase** | Non — mais phrase VAD → ~200–400 ms après fin de phrase | ~640 Mo INT8 | **CC-BY 4.0** | 6,91 % (v2) / 7,03 % (v3) Open ASR Leaderboard | 36× temps réel (334 s en 9,4 s, 2 threads, sherpa) ; 18–30× rapporté | ✅ **Confirmation / QUALITY** |
| **Parakeet Unified 0.6B** | TDT streaming bufferisé | Oui (bufferisé) | ~730 Mo Q8 | CC-BY / OML ⚠️ à vérifier | 6,29 % à 1,12 s de latence 🏷️ | 1,12 s de buffer | 🔍 À évaluer Phase 3, licence à clarifier |
| **Faster-Whisper Small/Base** (CTranslate2) | Whisper, offline 30 s | **Non** — padding 30 s, pas de provisoires natifs | 484 Mo (Small, disque) | MIT (code) / poids Whisper | Small ~5–6 % LibriSpeech | Small INT8 : 102 s pour 13 min sur i7-12700K 8 threads = **7,6× RT**, 1 477 Mo RAM | ⚠️ Fallback multilingue, pas défaut EN streaming |
| **Whisper.cpp Small Q8** | Whisper GGML | Non | ~500 Mo Q8 | MIT | idem | CPU : 125 s / 13 min (fp32) vs 102 s Faster-Whisper INT8 ; RAM plus faible | ⚠️ Fallback si CTranslate2 indisponible |
| **Zipformer Streaming 20M** (sherpa-onnx) | Transducer streaming | Oui | ~30 Mo | Apache-2.0 | ~10–15 % (anglais, accents fragiles) | Très rapide, Cortex-A7 compatible | ⚠️ ECO ultime, qualité insuffisante seule |
| **Vosk** (Kaldi) | HMM/DNN offline | Partiel (partiels faibles) | 50 Mo – 1 Go selon modèle | Apache-2.0 | 10–20 % selon modèle, accents faibles | Rapide mais précision en retrait | ❌ Rejeté comme défaut (gardé en secours RAM < 4 Go) |
| **Whisper Large-v3** | 1,55 Md params | Non | 3,1 Go | MIT | 8,18 % Open ASR | 11,3 s de latence 🏷️, RAM > 3 Go | ❌ Incompatible CPU temps réel |

### 1.2 Analyse

**Le point décisif n'est pas le WER seul, c'est le *mode* de sortie.**
- Whisper (toutes implémentations) traite des fenêtres de 30 s et ne produit pas de résultats provisoires fiables pendant la parole. En pratique, on attend la fin d'un segment VAD, puis on transcrit : latence = durée de la phrase + temps de transcription. C'est acceptable pour des sous-titres, **insuffisant pour un doublage fluide** où l'on veut commencer à traduire dès qu'une proposition est fiable.
- **Moonshine v2** est conçu pour le streaming : encodeur à fenêtre glissante, 80 ms de lookahead, premier mot en ~150 ms, et il *révise* ses hypothèses. C'est exactement le « provisoire → confirmé » exigé par le cahier des charges. Licence MIT = utilisable commercialement sans restriction. Taille INT8 compatible ECO.
- **Parakeet** est le meilleur compromis précision/vitesse *par phrase* : WER ~7 % sur des jeux durs (réunions, accents), ponctuation et timestamps natifs, 36× temps réel sur CPU. Son défaut : pas de streaming mot-à-mot (sauf Unified, plus lourd). On l'utilise donc en **confirmation** : Moonshine produit le provisoire en direct, Parakeet re-transcrit le segment fermé et corrige avant TTS si le temps le permet.

**Architecture ASR retenue (double moteur, un seul actif à la fois) :**
```
Audio 16 kHz ──► VAD (Silero) ──► Moonshine Streaming (provisoires, 200 ms)
                                      │
                                      └─► Segment fermé ──► Parakeet INT8 (confirmation, option QUALITY/BALANCED)
                                                              │
                                                              ▼
                                                        Texte confirmé → MT
```
En ECO, on désactive Parakeet (Moonshine seul). En QUALITY, on active les deux en parallèle sur des threads différents — jamais les deux modèles lourds en même temps que Kokoro sur 4 cœurs (voir 05).

**Accents & multi-locuteurs :** Parakeet et Whisper sont plus robustes aux accents que Moonshine Tiny. Le benchmark (03) doit inclure : anglais américain, britannique, indien, nigérian, français accentué, bruit de fond YouTube (musique, rires). Si Moonshine Small décroche sur un accent, la confirmation Parakeet compense.

**Licences ASR :** Moonshine anglais MIT ✅ · Parakeet CC-BY 4.0 ✅ (attribution requise) · Whisper MIT ✅ · **Moonshine non-anglais = Moonshine Community License (non-commercial / < 1 M$ CA)** ⚠️ — donc l'anglais d'abord, et toute extension multilingue passera par Whisper/Parakeet, pas par Moonshine non-EN.

---

## 2. Traduction automatique — anglais → français

| Moteur / modèle | Taille INT8 | Licence poids | Qualité EN→FR | Latence CPU INT8 (phrase ~20 tokens) | Verdict |
|---|---|---|---|---|---|
| **Helsinki-NLP opus-mt-en-fr (MarianMT)** via CTranslate2 | **~85 Mo** (78 Mo poids + tokenizer) | Apache-2.0 / CC-BY ✅ | BLEU 33–40 (news), **50,5 Tatoeba**, chrF 0,60–0,67 | **88–150 ms** (100–150 ms mesuré, 88 ms P50 dans un projet similaire) | ✅ **Défaut** |
| **NLLB-200 distilled 600M** via CTranslate2 | ~600 Mo RAM, 2,4 Go fp32 disque | **CC-BY-NC 4.0** ⚠️ **NON COMMERCIAL** | BLEU 42,1 (Flores+, EN→FR) vs 44,0 pour 3,3 Md ; meilleur sur langues rares | 200–310 ms P50 | ⚠️ Optionnel uniquement, avertissement licence bloquant, jamais bundlé par défaut |
| **M2M-100 (418M / 1,2 Md)** | 400 Mo – 1,2 Go | CC-BY-NC ⚠️ | Bon multilingue, en retrait sur EN→FR vs Marian dédié | 250–400 ms | ❌ Rejeté (licence + taille, pas de gain EN→FR) |
| **Argos Translate** (Marian/OPUS sous-jacent) | ~100 Mo | MIT (code) | = Marian sous-jacent, mais runtime Python plus lent, pas d'INT8 CTranslate2 natif | 200–400 ms | ❌ Rejeté comme défaut (gardé en secours si CTranslate2 indisponible) |
| **mBART / T5 multilingue** | 600 Mo – 2,4 Go | Apache-2.0 | Inférieur à Marian dédié EN→FR, plus lent | > 300 ms | ❌ Rejeté |

### 2.1 Pourquoi MarianMT gagne pour EN→FR

- **Spécialisation** : un modèle dédié EN→FR de 77 M params bat un modèle multilingue 10× plus gros sur cette paire, tout en étant 5× plus léger.
- **CTranslate2 INT8** : 2–8× plus rapide que Transformers, perte BLEU négligeable (27,65 vs 27,90 dans le benchmark officiel EN→DE), RAM divisée par ~4.
- **Licence commerciale** : Apache-2.0 / CC-BY, contrairement à NLLB/M2M en CC-BY-NC. C'est un critère éliminatoire pour un produit commercial.

### 2.2 Contexte glissant (cohérence)

MarianMT ne prend pas de contexte nativement. On implémente :
1. **Fenêtre de contexte** : on traduit `segment + [SEP] + segment_précédent` ? Non — Marian est entraîné phrase à phrase, le contexte long dégrade. 
2. **Méthode retenue** : traduction phrase à phrase, puis **post-traitement de cohérence** : glossaire utilisateur (noms propres YouTube), mémoire des 2 dernières traductions pour les pronoms, et interdiction de retraduire un segment déjà prononcé.
3. **Alternative QUALITY** : NLLB (optionnel) ou un petit modèle LLM local (Qwen 0,5B) pour réécrire — hors chemin critique, jamais bloquant.

Le benchmark mesurera BLEU/chrF **et** une évaluation humaine de fluidité sur 50 phrases YouTube réelles (voir 03).

---

## 3. Synthèse vocale (TTS) — voix française naturelle, CPU

| Moteur / voix FR | Taille | Licence | RTF CPU (audio / temps calcul) | Premier audio | Naturalité FR | Verdict |
|---|---|---|---|---|---|---|
| **Piper fr_FR-siwis-medium** (F) | ~64 Mo | Voix **CC-BY 4.0** ; moteur **GPL-3.0** (2025, espeak-ng) ⚠️ | **×8,3** (2 cœurs ARM, 12 runs) ; ×5,1 à 1 thread | ~180–390 ms | Bonne, claire, légèrement « synthétique » | ✅ **Défaut BALANCED/ECO** |
| **Piper fr_FR-tom-medium** (M) | ~64 Mo | Voix **AGPLv3** ⚠️ | ×4,5 (2 cœurs) | ~390 ms | Bonne, masculine | ✅ Défaut voix M, **audit licence requis** |
| Piper fr_FR-siwis-low / upmc / mls / gilles | 15–64 Mo | Variables par voix | ×8–×12 (low) | < 200 ms | Moins naturelle (low) | ⚠️ ECO extrême |
| **Kokoro-82M ff_siwis** (F, multilingue) | 326 Mo disque, **1,2 Go RSS** | Apache-2.0 ✅ | **×0,91** (2 cœurs) — *plus lent que temps réel* ; 1,5 s premier audio | 1,5 s | **Excellente**, expressive, intonation naturelle | ⚠️ QUALITY uniquement (8+ cœurs / GPU), jamais ECO |
| **Pocket-TTS 100M** (Kyutai) | 236 Mo, 968 Mo RSS (PyTorch) | MIT ✅ | 24 % RTF sur 2 cœurs (×4,2), premier audio **71 ms**, streaming 80 ms | 71 ms | Très bonne, clonage de voix | 🔍 Piste d'avenir — checkpoint FR / ONNX à valider Phase 5 |
| LinnetTTS 41M | 83 Mo fp16 | À vérifier | ×~3 (1 cœur, rapporté) | 87 ms | Bonne | 🔍 Veille |

### 3.1 Leçon des benchmarks CPU

Sur la **même machine, même texte, même protocole** (2 cœurs ARM) :
- Piper siwis : **×8,11 – ×8,47**
- Kokoro-82M : **×0,91 – ×0,93** (il calcule plus lentement qu'il ne parle)

Kokoro est plus naturel, mais **inutilisable en temps réel sur un CPU modeste**. Le retenir comme défaut serait une erreur d'architecture. On le propose en option QUALITY avec avertissement explicite, et on optimise Piper (vitesse 1,0×, prosodie réglable).

### 3.2 Licences TTS — point de vigilance majeur

- **Piper moteur GPL-3.0** : si on *distribue* le binaire Piper dans l'installateur, on doit fournir le code source correspondant. Solution : exécuter Piper comme **processus séparé non modifié** (agrégation, pas dérivation) + page de licences dans l'app + offre de source. À faire valider par un juriste avant release.
- **Voix Piper** : chaque voix a sa propre licence (siwis CC-BY ✅, tom AGPLv3 ⚠️). On ne bundle que les voix dont la licence est compatible avec notre distribution, les autres sont téléchargeables avec avertissement.
- **Kokoro Apache-2.0** ✅, **Pocket-TTS MIT** ✅ — licences propres.

### 3.3 Voix proposées au lancement

| Voix | Moteur | Profil | Usage |
|---|---|---|---|
| Léa (F) — fr_FR-siwis-medium | Piper | BALANCED | Défaut |
| Hugo (M) — fr_FR-tom-medium* | Piper | BALANCED | Défaut M (*si licence OK, sinon fr_FR-upmc-medium) |
| Léa Light — fr_FR-siwis-low | Piper | ECO | CPU < 4 cœurs |
| Kokoro ff_siwis | Kokoro | QUALITY | Option naturelle |

---

## 4. Synthèse des choix

```
ASR streaming  : Moonshine v2 Small INT8 (MIT)          — provisoires en ~150 ms
ASR confirm.   : Parakeet TDT 0.6B v3 INT8 (CC-BY)     — phrase fermée, WER ~7 %
MT EN→FR       : opus-mt-en-fr INT8 CTranslate2 (Apache) — ~85 Mo, ~100 ms
TTS FR         : Piper siwis/tom (60 Mo/voix)          — ×8 temps réel, ~200 ms
TTS QUALITY    : Kokoro-82M (Apache)                   — option, 8+ cœurs
Fallback multi : Faster-Whisper Small INT8 (MIT)       — si autre langue source
```

Aucun de ces choix n'est définitif sans le benchmark local (03). Chaque moteur est remplaçable via le contrat gRPC (01_Architecture §3.4).
