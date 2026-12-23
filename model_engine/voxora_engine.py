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
    def __init__(self) -> None:
        self.adapter: EngineAdapter | None = None
        self.path: str | None = None
        self.engine: str | None = None

    @property
    def model(self):
        return getattr(self.adapter, "model", getattr(self.adapter, "voice", None))

    def load(self, model_path: str, adapter_hint: str | None = None) -> dict[str, Any]:
        inspected = inspect_model(model_path, adapter_hint)
        if inspected["status"] != "ready_to_load":
            details = inspected["errors"] + inspected["missingFiles"] + inspected["warnings"]
            raise RuntimeError("Modèle non prêt : " + "; ".join(details))
        resolved = inspected["path"]
        if self.adapter is not None:
            if self.path == resolved:
                return {"status": "loaded", "path": self.path, "alreadyLoaded": True, "engine": self.engine}
            raise RuntimeError("Un autre modèle est déjà chargé. Déchargez-le avant d’en charger un autre.")
        adapter_type = ENGINE_ADAPTERS.get(inspected["engine"])
        if adapter_type is None:
            raise RuntimeError(f"Moteur non pris en charge : {inspected['engine']}")
        memory_before = system_memory()
        if memory_before:
            estimated_need = max(512 * 1024 * 1024, int(inspected["totalBytes"] * 1.5))
            if memory_before["availableBytes"] < estimated_need:
                raise RuntimeError(
                    f"Mémoire insuffisante : environ {memory_before['availableBytes'] // (1024 * 1024)} Mo disponibles, "
                    f"{estimated_need // (1024 * 1024)} Mo estimés nécessaires. Fermez des applications ou libérez de la RAM, puis réessayez."
                )
        adapter = adapter_type()
        try:
            adapter.load(inspected)
        except (MemoryError, RuntimeError) as exc:
            message = str(exc)
            if isinstance(exc, MemoryError) or any(token in message.lower() for token in ("out of memory", "not enough memory", "cannot allocate memory", "defaultcpuallocator")):
                raise RuntimeError(f"Mémoire insuffisante pendant le chargement du modèle : {message}. Fermez des applications, déchargez un autre modèle ou utilisez un modèle plus petit.") from exc
            raise
        self.adapter, self.path, self.engine = adapter, resolved, inspected["engine"]
        result = {"status": "loaded", "path": resolved, "alreadyLoaded": False, "engine": self.engine, "device": "cpu", "memory": system_memory()}
        if self.engine == FASTER_WHISPER_ID:
            result["computeType"] = "int8"
        return result

    def transcribe(self, audio_path: str, language: str | None = None, task: str = "transcribe") -> dict[str, Any]:
        if not isinstance(self.adapter, FasterWhisperAdapter):
            raise RuntimeError("Le modèle chargé ne prend pas en charge la transcription ASR.")
        audio = Path(audio_path).expanduser()
        if not audio.is_file() or not _is_readable_file(audio)[0]:
            raise RuntimeError("Le fichier audio de test est absent, vide ou illisible.")
        return self.adapter.transcribe(str(audio), language, task)

    def translate(self, text: str) -> dict[str, Any]:
        if not isinstance(self.adapter, TransformersAdapter):
            raise RuntimeError("Le modèle chargé ne prend pas en charge la traduction Transformers/MarianMT.")
        return self.adapter.translate(text)

    def synthesize(self, text: str) -> dict[str, Any]:
        if not isinstance(self.adapter, PiperAdapter):
            raise RuntimeError("Le modèle chargé ne prend pas en charge la synthèse vocale Piper.")
        return self.adapter.synthesize(text)

    def unload(self) -> dict[str, Any]:
        if self.adapter is None:
            return {"status": "unloaded", "alreadyUnloaded": True}
        self.adapter.unload()
        self.adapter = None
        self.path = None
        self.engine = None
        return {"status": "unloaded", "alreadyUnloaded": False}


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
                response = system_memory()
            elif command == "load":
                response = runtime.load(str(request.get("path", "")), request.get("adapterHint"))
            elif command == "transcribe":
                response = runtime.transcribe(str(request.get("audioPath", "")), request.get("language"), request.get("task", "transcribe"))
            elif command == "translate":
                response = runtime.translate(str(request.get("text", "")))
            elif command == "synthesize":
                response = runtime.synthesize(str(request.get("text", "")))
            elif command == "unload":
                response = runtime.unload()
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
