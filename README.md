# VOXORA AI — Real-Time Universal Voice Translator

> **Document de cadrage Phase 1 — Recherche, architecture et décisions**
> Date : 3 décembre 2026 · Version 1.0 · Statut : **À valider avant tout code**
> Langue de référence du produit : **Anglais → Français** (YouTube / vidéo étrangère → doublage français naturel)
> Cible : Windows 10/11, **CPU uniquement**, 100 % local, hors-ligne après téléchargement des modèles.

---

## 1. Ce que VOXORA AI doit faire (et ne pas faire)

**Faire :** l'utilisateur lance VOXORA, clique *Démarrer*, ouvre YouTube, lance une vidéo en anglais. VOXORA capture le son système (WASAPI Loopback), transcrit l'anglais en continu, traduit en français, génère une voix française naturelle, la restitue **pendant** la lecture, et affiche les sous-titres original + traduit. L'impression recherchée : *« la vidéo est doublée en français »*.

**Ne pas faire :** télécharger la vidéo, appeler une API cloud payante obligatoire, simuler des performances, présenter un modèle *batch* comme *streaming*, ou livrer des boutons fictifs.

## 2. Livrables de cette Phase 1

| # | Document | Question à laquelle il répond |
|---|---|---|
| 01 | [Architecture technique](docs/01_Architecture_Technique.md) | Comment les modules sont séparés et communiquent ? |
| 02 | [Comparatif des modèles](docs/02_Comparatif_Modeles.md) | ASR / MT / TTS : que choisir, pourquoi, avec quelles licences ? |
| 03 | [Benchmark reproductible](docs/03_Benchmark_Reproductible.md) | Comment valider chaque choix sur de vrais CPU ? |
| 04 | [Diagramme du pipeline](docs/04_Diagramme_Pipeline.md) | Où sont les files, les priorités, le budget de latence ? |
| 05 | [Besoins matériels & profils](docs/05_Besoins_Materiels_Profils.md) | ECO / BALANCED / QUALITY / AUTO : que peut tourner où ? |
| 06 | [Plan de développement](docs/06_Plan_Developpement.md) | Les 9 phases, les jalons, les critères d'acceptation |
| 07 | [Risques techniques](docs/07_Risques_Techniques.md) | Ce qui peut casser le produit, et comment on le mitige |
| 08 | [Décisions justifiées (ADR)](docs/08_Decisions_Technologiques.md) | Chaque choix tracé, réversible, avec alternatives rejetées |
| 09 | [Spécification UI/UX](docs/09_Specification_UI_UX.md) | Les 6 écrans, inspirés de vos captures Transcription Suite / Aetheria |

## 3. Décision synthétique (à valider)

| Maillon | Choix par défaut (BALANCED) | Alternative QUALITY | Alternative ECO |
|---|---|---|---|
| **Runtime IA** | sherpa-onnx (ONNX Runtime) + CTranslate2 + Piper ONNX | idem + Kokoro-82M | idem, modèles plus petits |
| **ASR streaming** | **Moonshine v2 Streaming Small 123M INT8** (MIT) — vrai streaming, résultats provisoires | **Parakeet TDT 0.6B v3 INT8** (CC-BY) sur segments VAD — meilleur WER, latence = phrase | Moonshine Tiny 34M ou Zipformer 20M |
| **ASR de confirmation** | Parakeet sur segment fermé (option) | idem | Whisper.cpp Small Q8 (multilingue) |
| **Traduction EN→FR** | **Helsinki-NLP opus-mt-en-fr (MarianMT) INT8 via CTranslate2** (~85 Mo, ~100 ms) | NLLB-200 distilled 600M INT8 **optionnel, non commercial** ⚠️ licence CC-BY-NC | MarianMT INT8 beam 1 |
| **TTS français** | **Piper fr_FR-siwis-medium** (F) + fr_FR-tom-medium (M) — RTF ×8, ~60 Mo/voix | **Kokoro-82M ff_siwis** — plus naturel, mais RTF ×0,9 sur 2 cœurs ⚠️ | Piper low (fr_FR-siwis-low) |
| **Capture** | WASAPI Loopback via `cpal` (Rust) | idem + capture ciblée par processus (Win 10 2004+) | idem, mode secours micro |
| **Desktop** | Tauri 2 + React + TypeScript + Tailwind | idem | idem |
| **Cœur natif** | Rust (audio, files, supervision des sidecars) | idem | idem |

**Budget de latence visé (à mesurer, non garanti) : 1,2 – 2,8 s** entre la parole anglaise et le début de la voix française, en conditions favorables sur CPU moderne 8 cœurs. Voir §4 du pipeline.

## 4. Principe non négociable

> **La qualité de l'expérience audio prime sur tout.** Si le système prend du retard, on jette les traductions obsolètes et on privilégie la fraîcheur et la cohérence — on ne lit jamais un doublage en retard de 10 secondes.

## 5. Prochaine étape

Valider (ou corriger) les décisions du tableau ci-dessus. Ensuite seulement : **Phase 2 — prototype audio** (capture WASAPI stable 30 min en continu, sans IA). Aucun code IA avant ce jalon.

---

*Sources de benchmark citées dans les documents : sherpa-onnx, Moonshine v2 (arXiv 2602.12241), Open ASR Leaderboard, faster-whisper / CTranslate2, Helsinki-NLP OPUS-MT, benchmarks CPU Piper vs Kokoro-82M vs Pocket-TTS (2025-2026). Chaque chiffre est accompagné de sa machine et de sa méthode — voir 03_Benchmark.*
