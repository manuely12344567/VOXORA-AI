#!/usr/bin/env python3
"""Local model manager and CPU inference worker for VOXORA AI.

Supported runtimes: Faster-Whisper/CTranslate2 ASR, MarianMT/Transformers
translation, and Piper/ONNX Runtime TTS. Model weights are never downloaded.
"""
from __future__ import annotations

import base64
import gc
import importlib.util
import io
import json
import os
import sys
import traceback
import wave
from pathlib import Path
from typing import Any

FASTER_WHISPER_ID = "faster-whisper"
TRANSFORMERS_ID = "transformers"
PIPER_ID = "piper-onnxruntime"
MAX_SYNTHESIS_TEXT = 1000
MAX_PIPELINE_SOURCE_CHARS = 30_000
PIPELINE_CHUNK_CHARS = 300
PIPELINE_SPEECH_GAP_MS = 100

try:
    from model_registry import ModelRegistry
except ImportError:  # PyInstaller frozen entrypoint
    from model_engine.model_registry import ModelRegistry

MODEL_REGISTRY = ModelRegistry()


def configure_utf8_stdio() -> None:
    """Keep the worker's line-delimited JSON protocol UTF-8 on Windows and Linux."""
    for stream, errors in ((sys.stdin, "strict"), (sys.stdout, "backslashreplace"), (sys.stderr, "backslashreplace")):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors=errors)


def system_memory() -> dict[str, int] | None:
    """Return physical RAM totals without requiring a third-party monitor package."""
    try:
        if os.name == "nt":
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]

            status = MemoryStatus()
            status.dwLength = ctypes.sizeof(MemoryStatus)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return {"totalBytes": int(status.ullTotalPhys), "availableBytes": int(status.ullAvailPhys)}
        page_size = os.sysconf("SC_PAGE_SIZE")
        total_pages = os.sysconf("SC_PHYS_PAGES")
        available_pages = os.sysconf("SC_AVPHYS_PAGES")
        return {"totalBytes": int(page_size * total_pages), "availableBytes": int(page_size * available_pages)}
    except (AttributeError, OSError, ValueError):
        return None


def _split_transcript_sentences(text: str) -> list[str]:
    """Split at likely sentence endings while retaining punctuation and all words."""
    normalized = " ".join(text.split())
    if not normalized:
        return []

    abbreviations = {"mr.", "mrs.", "ms.", "dr.", "prof.", "e.g.", "i.e."}
    sentences: list[str] = []
    start = 0
    index = 0
    while index < len(normalized):
        if normalized[index] not in ".!?…":
            index += 1
            continue
        if (normalized[index] == "." and index > 0 and index + 1 < len(normalized)
                and normalized[index - 1].isdigit() and normalized[index + 1].isdigit()):
            index += 1
            continue

        end = index + 1
        while end < len(normalized) and normalized[end] in "\\\"'”’)]}":
            end += 1
        if end < len(normalized) and not normalized[end].isspace():
            index += 1
            continue
        candidate = normalized[start:end].strip()
        last_word = candidate.lower().split()[-1] if candidate else ""
        if last_word in abbreviations:
            index = end
            continue
        if candidate:
            sentences.append(candidate)
        start = end
        while start < len(normalized) and normalized[start].isspace():
            start += 1
        index = start

    trailing = normalized[start:].strip()
    if trailing:
        sentences.append(trailing)
    return sentences


def _split_oversized_text(text: str, max_chars: int) -> list[str]:
    """Split an unusually long sentence at whitespace, hard-splitting only long tokens."""
    chunks: list[str] = []
    current = ""
    for word in text.split():
        pieces = [word[index:index + max_chars] for index in range(0, len(word), max_chars)]
        for piece in pieces:
            candidate = f"{current} {piece}".strip()
            if current and len(candidate) > max_chars:
                chunks.append(current)
                current = piece
            else:
                current = candidate
    if current:
        chunks.append(current)
    return chunks


def chunk_transcript_text(transcription: dict[str, Any], max_chars: int = 300) -> list[str]:
    """Pack complete sentences into bounded MT/TTS chunks where possible."""
    if max_chars < 1:
        raise ValueError("La taille d’un segment doit être positive.")
    segments = transcription.get("segments")
    source_parts = [str(segment.get("text", "")).strip() for segment in segments or [] if isinstance(segment, dict)]
    if not any(source_parts):
        source_parts = [str(transcription.get("text", "")).strip()]

    sentences = _split_transcript_sentences(" ".join(part for part in source_parts if part))
    chunks: list[str] = []
    current = ""
    for sentence in sentences:
        if len(sentence) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            chunks.extend(_split_oversized_text(sentence, max_chars))
            continue
        candidate = f"{current} {sentence}".strip()
        if current and len(candidate) > max_chars:
            chunks.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks


def inspect_model(model_path: str, adapter_hint: str | None = None, category_hint: str | None = None) -> dict[str, Any]:
    """Inventory generic files, then delegate family validation to its adapter."""
    return MODEL_REGISTRY.inspect(model_path, adapter_hint, category_hint)


class EngineAdapter:
    """Lifecycle contract implemented independently by each inference engine."""
    engine_id = ""

    def load(self, inspection: dict[str, Any]) -> None:
        raise NotImplementedError

    def transcribe(self, audio_path: str, language: str | None, task: str) -> dict[str, Any]:
        raise RuntimeError("La transcription n’est pas prise en charge par ce moteur.")

    def translate(self, text: str) -> dict[str, Any]:
        raise RuntimeError("La traduction n’est pas prise en charge par ce moteur.")

    def synthesize(self, text: str) -> dict[str, Any]:
        raise RuntimeError("La synthèse vocale n’est pas prise en charge par ce moteur.")

    def unload(self) -> None:
        raise NotImplementedError


class FasterWhisperAdapter(EngineAdapter):
    engine_id = FASTER_WHISPER_ID

    def __init__(self) -> None:
        self.model = None
        self.path: str | None = None

    def load(self, inspection: dict[str, Any]) -> None:
        from faster_whisper import WhisperModel

        self.model = WhisperModel(
            inspection["path"], device="cpu", compute_type="int8",
            cpu_threads=max(1, min(os.cpu_count() or 1, 4)), num_workers=1,
            local_files_only=True,
        )
        self.path = inspection["path"]

    def transcribe(self, audio_path: str, language: str | None, task: str) -> dict[str, Any]:
        if self.model is None:
            raise RuntimeError("Aucun modèle ASR n’est chargé.")
        if task not in {"transcribe", "translate"}:
            raise RuntimeError("La tâche doit être transcribe ou translate.")
        segments, info = self.model.transcribe(audio_path, language=language or None, task=task, beam_size=1, vad_filter=True)
        output = [{"start": float(segment.start), "end": float(segment.end), "text": segment.text} for segment in segments]
        return {
            "status": "usable", "path": self.path, "language": info.language,
            "languageProbability": float(info.language_probability), "duration": float(info.duration),
            "segments": output, "text": "".join(segment["text"] for segment in output).strip(),
        }

    def unload(self) -> None:
        self.model = None
        self.path = None
        gc.collect()


class TransformersAdapter(EngineAdapter):
    engine_id = TRANSFORMERS_ID

    def __init__(self) -> None:
        self.model = None
        self.tokenizer = None
        self.path: str | None = None

    def load(self, inspection: dict[str, Any]) -> None:
        import torch
        from transformers import MarianMTModel, MarianTokenizer

        torch.set_num_threads(max(1, min(os.cpu_count() or 1, 4)))
        try:
            torch.set_num_interop_threads(1)
        except RuntimeError:
            # PyTorch permits this only before its first parallel work begins.
            pass
        self.tokenizer = MarianTokenizer.from_pretrained(
            inspection["path"], local_files_only=True,
        )
        self.model = MarianMTModel.from_pretrained(
            inspection["path"], local_files_only=True,
        ).to("cpu")
        self.model.eval()
        self.path = inspection["path"]

    def translate(self, text: str) -> dict[str, Any]:
        if self.model is None or self.tokenizer is None:
            raise RuntimeError("Aucun modèle de traduction n’est chargé.")
        value = text.strip()
        if not value:
            raise RuntimeError("Saisissez un texte à traduire.")
        if len(value) > 1000:
            raise RuntimeError("Le texte de test est limité à 1000 caractères.")
        import torch
        encoded = self.tokenizer(value, return_tensors="pt", truncation=True, max_length=512)
        with torch.inference_mode():
            tokens = self.model.generate(**encoded, num_beams=1, max_new_tokens=256)
        translated = self.tokenizer.decode(tokens[0], skip_special_tokens=True)
        if not translated.strip():
            raise RuntimeError("Le modèle n’a produit aucun texte traduit.")
        return {"status": "usable", "engine": self.engine_id, "path": self.path,
                "sourceText": value, "translatedText": translated}

    def unload(self) -> None:
        self.model = None
        self.tokenizer = None
        self.path = None
        gc.collect()


class PiperAdapter(EngineAdapter):
    engine_id = PIPER_ID

    def __init__(self) -> None:
        self.voice = None
        self.path: str | None = None
        self.config_path: str | None = None

    def load(self, inspection: dict[str, Any]) -> None:
        import onnxruntime as ort
        from piper_tts.config import PiperConfig
        from piper_tts.voice import ESPEAK_DATA_DIR, PiperVoice

        root = Path(inspection["path"])
        model_path = root / inspection["modelFile"]
        config_path = root / inspection["configFile"]
        with config_path.open("r", encoding="utf-8") as config_file:
            voice_config = PiperConfig.from_dict(json.load(config_file))

        # Keep CPU thread use bounded for the i5 / 8 GB target.
        session_options = ort.SessionOptions()
        session_options.intra_op_num_threads = max(1, min(os.cpu_count() or 1, 4))
        session_options.inter_op_num_threads = 1
        session_options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        session = ort.InferenceSession(
            str(model_path), sess_options=session_options, providers=["CPUExecutionProvider"]
        )
        self.voice = PiperVoice(
            session=session, config=voice_config,
            espeak_data_dir=ESPEAK_DATA_DIR, download_dir=root,
        )
        self.path = inspection["path"]
        self.config_path = inspection["configFile"]

    def synthesize(self, text: str) -> dict[str, Any]:
        if self.voice is None:
            raise RuntimeError("Aucun modèle Piper n’est chargé.")
        value = text.strip()
        if not value:
            raise RuntimeError("Saisissez un texte à synthétiser.")
        if len(value) > MAX_SYNTHESIS_TEXT:
            raise RuntimeError(f"Le texte de test est limité à {MAX_SYNTHESIS_TEXT} caractères.")

        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wav_file:
            self.voice.synthesize_wav(value, wav_file)
        wav_bytes = wav_buffer.getvalue()
        if len(wav_bytes) <= 44 or not wav_bytes.startswith(b"RIFF"):
            raise RuntimeError("Piper n’a pas produit un fichier WAV valide.")
        with wave.open(io.BytesIO(wav_bytes), "rb") as wav_file:
            sample_rate = wav_file.getframerate()
            frames = wav_file.getnframes()
            channels = wav_file.getnchannels()
        if sample_rate <= 0 or frames <= 0:
            raise RuntimeError("La synthèse n’a produit aucun échantillon audio.")
        return {
            "status": "usable", "engine": self.engine_id, "text": value,
            "sampleRate": sample_rate, "channels": channels,
            "duration": frames / sample_rate,
            "wavBase64": base64.b64encode(wav_bytes).decode("ascii"),
        }

    def unload(self) -> None:
        self.voice = None
        self.path = None
        self.config_path = None
        gc.collect()


ENGINE_ADAPTERS: dict[str, type[EngineAdapter]] = {}


def register_engine_adapter(adapter_type: type[EngineAdapter]) -> None:
    """Register one inference implementation under its engine id."""
    engine_id = adapter_type.engine_id
    if not engine_id:
        raise ValueError("Un adaptateur d’inférence doit déclarer engine_id.")
    if engine_id in ENGINE_ADAPTERS:
        raise ValueError(f"Un adaptateur d’inférence existe déjà pour {engine_id}.")
    ENGINE_ADAPTERS[engine_id] = adapter_type


for _adapter_type in (FasterWhisperAdapter, TransformersAdapter, PiperAdapter):
    register_engine_adapter(_adapter_type)


class ModelRuntime:
    """Keep one independently managed model resident for each inference role.

    Requests run on the single worker loop, so CPU inference is serialized even while
    ASR, translation and TTS weights remain resident between segments.
    """
    def __init__(self) -> None:
        self.adapters: dict[str, EngineAdapter] = {}
        self.paths: dict[str, str] = {}

    @property
    def adapter(self):
        return next(iter(self.adapters.values()), None)

    @property
    def path(self):
        return next(iter(self.paths.values()), None)

    @property
    def engine(self):
        return next(iter(self.adapters.keys()), None)

    @property
    def model(self):
        adapter = self.adapter
        return getattr(adapter, "model", getattr(adapter, "voice", None)) if adapter else None

    def loaded_models(self) -> list[dict[str, str]]:
        return [{"engine": engine, "path": path} for engine, path in self.paths.items()]

    def load(self, model_path: str, adapter_hint: str | None = None) -> dict[str, Any]:
        inspected = inspect_model(model_path, adapter_hint)
        if inspected["status"] != "ready_to_load":
            details = inspected["errors"] + inspected["missingFiles"] + inspected["warnings"]
            raise RuntimeError("Modèle non prêt : " + "; ".join(details))
        resolved = inspected["path"]
        engine = inspected["engine"]
        if resolved in self.paths.values():
            return {"status": "loaded", "path": resolved, "alreadyLoaded": True, "engine": engine,
                    "loadedModels": self.loaded_models(), "memory": system_memory()}
        if engine in self.adapters:
            raise RuntimeError(f"Un modèle {engine} est déjà chargé ({self.paths[engine]}). Déchargez-le avant de le remplacer.")
        adapter_type = ENGINE_ADAPTERS.get(engine)
        if adapter_type is None:
            raise RuntimeError(f"Moteur non pris en charge : {engine}")
        memory_before = system_memory()
        if memory_before:
            estimated_need = max(512 * 1024 * 1024, int(inspected["totalBytes"] * 1.5))
            if memory_before["availableBytes"] < estimated_need:
                raise RuntimeError(
                    f"Mémoire insuffisante : environ {memory_before['availableBytes'] // (1024 * 1024)} Mo disponibles, "
                    f"{estimated_need // (1024 * 1024)} Mo estimés nécessaires. Les modèles déjà chargés restent prêts; "
                    "déchargez-en un ou utilisez un modèle plus léger."
                )
        adapter = adapter_type()
        try:
            adapter.load(inspected)
        except (MemoryError, RuntimeError) as exc:
            message = str(exc)
            if isinstance(exc, MemoryError) or any(token in message.lower() for token in ("out of memory", "not enough memory", "cannot allocate memory", "defaultcpuallocator")):
                raise RuntimeError(f"Mémoire insuffisante pendant le chargement du modèle : {message}. Fermez des applications, déchargez un autre modèle ou utilisez un modèle plus petit.") from exc
            raise
        self.adapters[engine] = adapter
        self.paths[engine] = resolved
        result = {"status": "loaded", "path": resolved, "alreadyLoaded": False, "engine": engine,
                  "device": "cpu", "loadedModels": self.loaded_models(), "memory": system_memory()}
        if engine == FASTER_WHISPER_ID:
            result["computeType"] = "int8"
        return result

    def transcribe(self, audio_path: str, language: str | None = None, task: str = "transcribe") -> dict[str, Any]:
        adapter = self.adapters.get(FASTER_WHISPER_ID)
        if not isinstance(adapter, FasterWhisperAdapter):
            raise RuntimeError("Chargez d’abord un modèle ASR Faster-Whisper.")
        audio = Path(audio_path).expanduser()
        if not audio.is_file():
            raise RuntimeError("Le fichier audio de test est absent, vide ou illisible.")
        try:
            with audio.open("rb") as audio_file:
                has_content = bool(audio_file.read(1))
        except OSError as exc:
            raise RuntimeError(f"Le fichier audio de test est illisible : {exc}") from exc
        if not has_content:
            raise RuntimeError("Le fichier audio de test est absent, vide ou illisible.")
        return adapter.transcribe(str(audio), language, task)

    def translate(self, text: str) -> dict[str, Any]:
        adapter = self.adapters.get(TRANSFORMERS_ID)
        if not isinstance(adapter, TransformersAdapter):
            raise RuntimeError("Chargez d’abord un modèle de traduction Transformers/MarianMT.")
        return adapter.translate(text)

    def synthesize(self, text: str) -> dict[str, Any]:
        adapter = self.adapters.get(PIPER_ID)
        if not isinstance(adapter, PiperAdapter):
            raise RuntimeError("Chargez d’abord un modèle de synthèse Piper.")
        return adapter.synthesize(text)

    def _combine_speech_segments(self, parts: list[dict[str, Any]], text: str) -> dict[str, Any]:
        if not parts:
            raise RuntimeError("La synthèse n’a produit aucun segment audio.")
        decoded: list[bytes] = []
        format_params: tuple[int, int, int, str, str] | None = None
        total_frames = 0
        for part in parts:
            try:
                wav_bytes = base64.b64decode(part["wavBase64"], validate=True)
                with wave.open(io.BytesIO(wav_bytes), "rb") as wav_file:
                    current_format = (wav_file.getnchannels(), wav_file.getsampwidth(), wav_file.getframerate(),
                                      wav_file.getcomptype(), wav_file.getcompname())
                    frames = wav_file.readframes(wav_file.getnframes())
            except (KeyError, ValueError, wave.Error) as exc:
                raise RuntimeError(f"Segment WAV Piper invalide : {exc}") from exc
            if format_params is None:
                format_params = current_format
            elif current_format != format_params:
                raise RuntimeError("Les segments Piper n’ont pas tous le même format audio.")
            decoded.append(frames)
            total_frames += len(frames) // (current_format[0] * current_format[1])

        assert format_params is not None
        channels, sample_width, sample_rate, compression, compression_name = format_params
        if compression != "NONE" or sample_rate <= 0 or sample_width <= 0:
            raise RuntimeError("Format WAV Piper non pris en charge pour l’assemblage.")
        gap_frames = sample_rate * PIPELINE_SPEECH_GAP_MS // 1000
        silence = bytes(gap_frames * channels * sample_width)
        combined = io.BytesIO()
        with wave.open(combined, "wb") as output:
            output.setnchannels(channels)
            output.setsampwidth(sample_width)
            output.setframerate(sample_rate)
            output.setcomptype(compression, compression_name)
            for index, frames in enumerate(decoded):
                if index:
                    output.writeframesraw(silence)
                    total_frames += gap_frames
                output.writeframesraw(frames)
            output.writeframes(b"")
        wav_bytes = combined.getvalue()
        return {"status": "usable", "engine": PIPER_ID, "text": text,
                "sampleRate": sample_rate, "channels": channels,
                "duration": total_frames / sample_rate,
                "wavBase64": base64.b64encode(wav_bytes).decode("ascii")}

    def process_dubbing_file(self, audio_path: str, language: str | None = None) -> dict[str, Any]:
        """Run a file through ASR, then each bounded text segment through MT -> TTS in order."""
        from time import perf_counter
        started = perf_counter()
        print("pipeline stage=asr state=started", file=sys.stderr, flush=True)
        transcription = self.transcribe(audio_path, language)
        asr_ms = round((perf_counter() - started) * 1000)
        print(f"pipeline stage=asr state=completed durationMs={asr_ms}", file=sys.stderr, flush=True)
        source_text = str(transcription.get("text", "")).strip()
        if not source_text:
            raise RuntimeError("Aucune parole reconnue; traduction et synthèse non lancées.")
        if len(source_text) > MAX_PIPELINE_SOURCE_CHARS:
            raise RuntimeError(f"La transcription dépasse {MAX_PIPELINE_SOURCE_CHARS} caractères pour ce test local; choisis un extrait plus court.")

        chunks = chunk_transcript_text(transcription, PIPELINE_CHUNK_CHARS)
        if not chunks:
            raise RuntimeError("La transcription ne contient aucun segment exploitable.")
        translated_parts: list[str] = []
        speech_parts: list[dict[str, Any]] = []
        translation_ms = 0
        tts_ms = 0
        for index, chunk in enumerate(chunks, start=1):
            print(f"pipeline stage=translation state=started segment={index}/{len(chunks)}", file=sys.stderr, flush=True)
            stage = perf_counter()
            translated = self.translate(chunk)
            translation_ms += round((perf_counter() - stage) * 1000)
            translated_text = str(translated.get("translatedText", "")).strip()
            if not translated_text:
                raise RuntimeError(f"MarianMT n’a produit aucun texte au segment {index}/{len(chunks)}.")
            if len(translated_text) > MAX_SYNTHESIS_TEXT:
                raise RuntimeError(f"La traduction du segment {index}/{len(chunks)} dépasse la limite Piper de {MAX_SYNTHESIS_TEXT} caractères.")
            translated_parts.append(translated_text)
            print(f"pipeline stage=translation state=completed segment={index}/{len(chunks)}", file=sys.stderr, flush=True)

            print(f"pipeline stage=tts state=started segment={index}/{len(chunks)}", file=sys.stderr, flush=True)
            stage = perf_counter()
            speech_parts.append(self.synthesize(translated_text))
            tts_ms += round((perf_counter() - stage) * 1000)
            print(f"pipeline stage=tts state=completed segment={index}/{len(chunks)}", file=sys.stderr, flush=True)

        translated_text = " ".join(translated_parts)
        translation = {"status": "usable", "engine": TRANSFORMERS_ID,
                       "path": self.paths[TRANSFORMERS_ID], "sourceText": source_text,
                       "translatedText": translated_text}
        speech = self._combine_speech_segments(speech_parts, translated_text)
        return {"status": "completed", "transcription": transcription, "translation": translation,
                "speech": speech, "timingsMs": {"asr": asr_ms, "translation": translation_ms,
                "tts": tts_ms, "total": round((perf_counter() - started) * 1000), "chunkCount": len(chunks)}}

    def unload(self, model_path: str | None = None) -> dict[str, Any]:
        engines = [engine for engine, path in self.paths.items() if model_path is None or path == model_path]
        for engine in engines:
            self.adapters.pop(engine).unload()
            self.paths.pop(engine, None)
        return {"status": "unloaded", "alreadyUnloaded": not engines,
                "unloadedEngines": engines, "loadedModels": self.loaded_models(), "memory": system_memory()}

def serve() -> int:
    runtime = ModelRuntime()
    for line in sys.stdin:
        try:
            request = json.loads(line)
            if not isinstance(request, dict):
                raise ValueError("Request must be a JSON object.")
            command = request.get("command")
            if command == "inspect":
                response = inspect_model(str(request.get("path", "")), request.get("adapterHint"), request.get("categoryHint"))
            elif command == "memory":
                response = {**(system_memory() or {}), "loadedModels": runtime.loaded_models()}
            elif command == "load":
                response = runtime.load(str(request.get("path", "")), request.get("adapterHint"))
            elif command == "transcribe":
                response = runtime.transcribe(str(request.get("audioPath", "")), request.get("language"), request.get("task", "transcribe"))
            elif command == "translate":
                response = runtime.translate(str(request.get("text", "")))
            elif command == "synthesize":
                response = runtime.synthesize(str(request.get("text", "")))
            elif command == "process_dubbing_file":
                response = runtime.process_dubbing_file(str(request.get("audioPath", "")), request.get("language"))
            elif command == "unload":
                response = runtime.unload(request.get("path"))
            elif command == "shutdown":
                runtime.unload()
                print(json.dumps({"ok": True, "status": "stopped"}), flush=True)
                return 0
            else:
                raise ValueError(f"Commande inconnue : {command}")
            print(json.dumps({"ok": True, "result": response}, ensure_ascii=False), flush=True)
        except Exception as exc:
            detail = str(exc)
            if isinstance(exc, MemoryError) or any(token in detail.lower() for token in ("out of memory", "not enough memory", "cannot allocate memory", "defaultcpuallocator")):
                detail = f"Mémoire insuffisante : {detail}. Fermez des applications ou utilisez un modèle plus léger."
            traceback.print_exc(file=sys.stderr)
            print(json.dumps({"ok": False, "error": detail, "type": type(exc).__name__}, ensure_ascii=False), flush=True)
    runtime.unload()
    return 0


if __name__ == "__main__":
    configure_utf8_stdio()
    if "--worker" in sys.argv:
        raise SystemExit(serve())
    if len(sys.argv) == 3 and sys.argv[1] == "--inspect":
        print(json.dumps(inspect_model(sys.argv[2]), ensure_ascii=False))
        raise SystemExit(0)
    if len(sys.argv) == 2 and sys.argv[1] == "--doctor":
        try:
            import ctranslate2
            import faster_whisper
            import onnxruntime
            import piper_tts
            import sentencepiece
            import torch
            import transformers
            print(json.dumps({
                "ok": True,
                "fasterWhisper": getattr(faster_whisper, "__version__", "installed"),
                "ctranslate2": ctranslate2.__version__,
                "piper": getattr(piper_tts, "__version__", "installed"),
                "onnxruntime": onnxruntime.__version__,
                "transformers": transformers.__version__,
                "torch": torch.__version__,
                "sentencepiece": sentencepiece.__version__,
            }))
            raise SystemExit(0)
        except Exception as exc:
            print(f"Runtime local incomplet : {exc}", file=sys.stderr)
            raise SystemExit(1)
    print("Usage: voxora_engine.py --worker | --inspect MODEL_DIR | --doctor", file=sys.stderr)
    raise SystemExit(2)
