#!/usr/bin/env python3
"""
VOXORA AI — Benchmark harness (Phase 1 scaffold)
================================================
Mesure reproductible RTF / latence / RAM / CPU / qualité pour ASR, MT, TTS.
Ne SIMULE rien : chaque moteur est lancé réellement. Si le modèle n'est pas
présent, le harness l'indique et saute proprement (aucun chiffre fictif).

Usage:
    python harness.py --profile balanced --engine asr
    python harness.py --profile eco --engine all
    python harness.py --compare results/

Dépendances (à figer dans requirements.txt):
    torch, onnxruntime, ctranslate2, sentencepiece, piper-tts,
    vosk, faster-whisper, psutil, jiwer, sacrebleu
"""
from __future__ import annotations
import argparse, json, os, time, sys, psutil, platform
from dataclasses import dataclass, asdict, field
from typing import Optional

PROFILES = {
    "eco":       {"cores": 4,  "ram_gb": 8},
    "balanced":  {"cores": 8,  "ram_gb": 16},
    "quality":   {"cores": 12, "ram_gb": 32},
}

@dataclass
class Metric:
    engine: str
    profile: str
    rtf: Optional[float] = None
    first_latency_ms: Optional[float] = None
    load_time_ms: Optional[float] = None
    ram_max_mb: Optional[float] = None
    cpu_avg_pct: Optional[float] = None
    quality: Optional[float] = None
    note: str = ""

def set_threads(n: int):
    os.environ["OMP_NUM_THREADS"] = str(n)
    os.environ["CT2_INTER_THREADS"] = str(n)
    os.environ["CT2_INTRA_THREADS"] = "1"

def now():
    return time.perf_counter()

def monitor(proc: psutil.Process, samples: list, stop_flag: list):
    """Échantillonne RAM/CPU tant que stop_flag[0] est True."""
    while stop_flag[0]:
        try:
            samples.append((proc.memory_info().rss / 1e6, proc.cpu_percent()))
        except Exception:
            pass
        time.sleep(0.05)

# ───────────────────────── ASR ─────────────────────────
def bench_asr(engine: str, audio_path: str, profile: str) -> Metric:
    m = Metric(engine=engine, profile=profile)
    set_threads(PROFILES[profile]["cores"])
    # TODO Phase 3: brancher sherpa-onnx / whisper / parakeet ici.
    # Structure de mesure (à remplir quand les poids seront présents) :
    #   t0 = now(); model = load(); m.load_time_ms = (now()-t0)*1e3
    #   for chunk in stream(audio_path, 200ms):
    #       t_in = now(); text = model.transcribe(chunk)
    #       m.first_latency_ms = m.first_latency_ms or (now()-t_in)*1e3
    #   RTF = processing_time / audio_duration
    #   WER via jiwer.compare()
    print(f"[ASR] {engine} — modèle non présent, saut propre (placez les poids dans models.toml).")
    m.note = "SKIPPED: model weights not downloaded yet"
    return m

# ───────────────────────── MT ─────────────────────────
def bench_mt(engine: str, src_path: str, profile: str) -> Metric:
    m = Metric(engine=engine, profile=profile)
    set_threads(PROFILES[profile]["cores"])
    # TODO Phase 4: brancher ctranslate2 opus-mt-en-fr INT8.
    #   Mesure P50/P95 sur 500 phrases; chrF++ via sacrebleu; note humaine à part.
    print(f"[MT] {engine} — modèle non présent, saut propre.")
    m.note = "SKIPPED: model weights not downloaded yet"
    return m

# ───────────────────────── TTS ─────────────────────────
def bench_tts(engine: str, text_path: str, profile: str) -> Metric:
    m = Metric(engine=engine, profile=profile)
    set_threads(PROFILES[profile]["cores"])
    # TODO Phase 5: brancher Piper / Kokoro.
    #   RTF = audio_len / compute_time ; first_latency = texte→1er chunk PCM.
    print(f"[TTS] {engine} — modèle non présent, saut propre.")
    m.note = "SKIPPED: model weights not downloaded yet"
    return m

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", choices=list(PROFILES), default="balanced")
    ap.add_argument("--engine", choices=["asr", "mt", "tts", "all"], default="all")
    ap.add_argument("--audio", default="dataset/eval_en_speech.wav")
    ap.add_argument("--out", default="results")
    a = ap.parse_args()

    os.makedirs(a.out, exist_ok=True)
    results: list[Metric] = []
    if a.engine in ("asr", "all"):
        results += [bench_asr("moonshine-small-int8", a.audio, a.profile),
                    bench_asr("parakeet-0.6b-int8", a.audio, a.profile),
                    bench_asr("whisper-small-int8", a.audio, a.profile)]
    if a.engine in ("mt", "all"):
        results += [bench_mt("opus-mt-en-fr-int8", "dataset/en_fr.tsv", a.profile)]
    if a.engine in ("tts", "all"):
        results += [bench_tts("piper-siwis-medium", "dataset/fr_sentences.txt", a.profile),
                    bench_tts("kokoro-82m-ff-siwis", "dataset/fr_sentences.txt", a.profile)]

    ts = time.strftime("%Y%m%d")
    path = os.path.join(a.out, f"{a.profile}_{ts}.json")
    with open(path, "w") as f:
        json.dump([asdict(r) for r in results], f, indent=2)
    print(f"\n[HARNESS] résultats → {path}")
    print("Aucun chiffre simulé : les moteurs réels seront mesurés en Phase 3-5.")

if __name__ == "__main__":
    main()
