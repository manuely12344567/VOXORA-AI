#!/usr/bin/env python3
"""Local model inspection and CPU inference worker for VOXORA AI.

Supported engines: Faster-Whisper/CTranslate2 for ASR and Piper/ONNX Runtime
for local TTS. No model or tokenizer files are downloaded by this worker.
"""
from __future__ import annotations

import base64
import gc
import importlib.util
import io
import json
import os
import stat
import sys
import wave
from pathlib import Path
from typing import Any

FASTER_WHISPER_ID = "faster-whisper"
PIPER_ID = "piper"
FASTER_REQUIRED = ("config.json", "model.bin", "tokenizer.json")
FASTER_VOCAB_GLOBS = ("vocabulary.*",)
FASTER_OPTIONAL_JSON = ("preprocessor_config.json",)
PIPER_CONFIG_KEYS = ("audio", "espeak", "num_symbols", "num_speakers", "phoneme_id_map")
MAX_SYNTHESIS_TEXT = 1000


def _is_readable_file(path: Path) -> tuple[bool, str | None]:
    try:
        info = path.stat()
        if not stat.S_ISREG(info.st_mode):
            return False, "not a regular file"
        if info.st_size <= 0:
            return False, "empty file"
        if info.st_mode & (stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH) == 0:
            return False, "no read permission bits"
        with path.open("rb") as stream:
            stream.read(1)
            stream.seek(max(0, info.st_size - 1))
            stream.read(1)
        return True, None
    except OSError as exc:
        return False, str(exc)


def _parse_json(path: Path) -> tuple[dict[str, Any] | None, str | None]:
    try:
        with path.open("r", encoding="utf-8") as stream:
            value = json.load(stream)
        if not isinstance(value, dict):
            return None, "expected a JSON object"
        return value, None
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        return None, str(exc)


def _scan_folder(root: Path) -> tuple[dict[str, Path], list[dict[str, Any]], int, list[str]]:
    found: dict[str, Path] = {}
    listed: list[dict[str, Any]] = []
    total_bytes = 0
    errors: list[str] = []
    try:
        for current, dirs, names in os.walk(root, followlinks=False):
            dirs[:] = [name for name in dirs if not (Path(current) / name).is_symlink()]
            for name in names:
                path = Path(current) / name
                if path.is_symlink():
                    errors.append(f"Lien symbolique refusé : {path.relative_to(root)}")
                    continue
                relative = path.relative_to(root).as_posix()
                try:
                    size = path.stat().st_size
                except OSError as exc:
                    size = 0
                    errors.append(f"Impossible de lire les informations de {relative} : {exc}")
                readable, reason = _is_readable_file(path)
                record = {"path": relative, "size": size, "readable": readable}
                if reason:
                    record["error"] = reason
                listed.append(record)
                total_bytes += size
                found.setdefault(relative, path)
    except OSError as exc:
        errors.append(f"Impossible d’examiner le dossier : {exc}")
    listed.sort(key=lambda item: item["path"].lower())
    return found, listed, total_bytes, errors


def _base_result(root: Path, category: str, engine: str, dependencies: dict[str, bool]) -> dict[str, Any]:
    return {
        "engine": engine,
        "category": category,
        "path": str(root.resolve(strict=False)),
        "status": "incomplete",
        "totalBytes": 0,
        "files": [],
        "detectedFiles": [],
        "missingFiles": [],
        "errors": [],
        "warnings": [],
        "dependencies": dependencies,
        "modelFile": None,
        "configFile": None,
    }


def inspect_model(model_path: str) -> dict[str, Any]:
    root = Path(model_path).expanduser()
    if root.is_symlink() or not root.exists() or not root.is_dir():
        result = _base_result(root, "Inconnu", "unknown", {})
        result["errors"].append("Le chemin sélectionné n’est pas un dossier local accessible.")
        return result

    found, listed, total_bytes, scan_errors = _scan_folder(root)
    root_names = {Path(name).name.lower(): name for name in found if "/" not in name}
    has_ct2 = "model.bin" in root_names
    has_faster_signature = has_ct2 or (
        "config.json" in root_names
        and ("tokenizer.json" in root_names or any(name.startswith("vocabulary.") for name in root_names))
    )
    onnx_names = sorted(
        [name for name in found if "/" not in name and name.lower().endswith(".onnx")],
        key=lambda name: (name.lower() != "model.onnx", name.lower()),
    )
    piper_sidecars = sorted(name for name in root_names.values() if name.lower().endswith(".onnx.json"))
    paired_onnx = [name for name in onnx_names if f"{name}.json" in found]
    piper_signature = bool(paired_onnx or piper_sidecars or any(name.lower() == "model.onnx" for name in onnx_names))

    if has_ct2 and piper_signature:
        result = _base_result(root, "Inconnu", "unknown", {})
        result["errors"] = scan_errors + ["Plusieurs formats de modèle sont présents. Importez chaque modèle depuis son propre dossier."]
        result["files"], result["detectedFiles"], result["totalBytes"] = listed, [item["path"] for item in listed], total_bytes
        result["status"] = "incompatible"
        return result

    if piper_signature:
        engine, category = PIPER_ID, "TTS"
        dependencies = {"piper_tts": importlib.util.find_spec("piper_tts") is not None,
                        "onnxruntime": importlib.util.find_spec("onnxruntime") is not None}
        if paired_onnx:
            model_file = paired_onnx[0]
        elif onnx_names:
            model_file = onnx_names[0]
        else:
            model_file = piper_sidecars[0][:-5]
        config_file = f"{model_file}.json"
        required = [model_file, config_file]
        result = _base_result(root, category, engine, dependencies)
        result["modelFile"], result["configFile"] = model_file, config_file
    elif has_faster_signature:
        engine, category = FASTER_WHISPER_ID, "ASR"
        dependencies = {"faster_whisper": importlib.util.find_spec("faster_whisper") is not None,
                        "ctranslate2": importlib.util.find_spec("ctranslate2") is not None}
        required = list(FASTER_REQUIRED)
        model_file, config_file = "model.bin", "config.json"
        result = _base_result(root, category, engine, dependencies)
        result["modelFile"], result["configFile"] = model_file, config_file
    else:
        result = _base_result(root, "Inconnu", "unknown", {})
        result["errors"] = scan_errors + ["Format de modèle non reconnu. Faster-Whisper attend model.bin; Piper attend un modèle .onnx avec son fichier .onnx.json associé."]
        result["files"], result["detectedFiles"], result["totalBytes"] = listed, [item["path"] for item in listed], total_bytes
        result["status"] = "incompatible"
        return result

    result["files"] = listed
    result["detectedFiles"] = [item["path"] for item in listed]
    result["totalBytes"] = total_bytes
    result["errors"].extend(scan_errors)
    missing: list[str] = []
    for relative in required:
        if relative not in found:
            missing.append(relative)
            continue
        file_record = next((item for item in listed if item["path"] == relative), None)
        if file_record and not file_record["readable"]:
            result["errors"].append(f"Fichier illisible : {relative} ({file_record.get('error', 'erreur inconnue')}).")

    if engine == FASTER_WHISPER_ID:
        if not any(Path(name).match(pattern) for name in found for pattern in FASTER_VOCAB_GLOBS):
            missing.append("vocabulary.*")
        json_files = [*FASTER_REQUIRED[:1], "tokenizer.json", *FASTER_OPTIONAL_JSON]
        for relative in json_files:
            if relative not in found:
                continue
            _, parse_error = _parse_json(found[relative])
            if parse_error:
                result["errors"].append(f"JSON invalide ({relative}) : {parse_error}")
    else:
        if config_file in found:
            config, parse_error = _parse_json(found[config_file])
            if parse_error:
                result["errors"].append(f"Configuration Piper invalide ({config_file}) : {parse_error}")
            elif config is not None:
                absent_keys = [key for key in PIPER_CONFIG_KEYS if key not in config]
                if absent_keys:
                    result["errors"].append(f"Configuration Piper incomplète ({config_file}) : champs absents {', '.join(absent_keys)}.")
                audio = config.get("audio")
                if not isinstance(audio, dict) or not isinstance(audio.get("sample_rate"), int) or audio.get("sample_rate", 0) <= 0:
                    result["errors"].append(f"Configuration Piper invalide ({config_file}) : audio.sample_rate doit être un entier positif.")
                espeak = config.get("espeak")
                if not isinstance(espeak, dict) or not isinstance(espeak.get("voice"), str) or not espeak.get("voice", "").strip():
                    result["errors"].append(f"Configuration Piper invalide ({config_file}) : espeak.voice est requis.")
                for key in ("num_symbols", "num_speakers"):
                    if not isinstance(config.get(key), int) or config.get(key, 0) <= 0:
                        result["errors"].append(f"Configuration Piper invalide ({config_file}) : {key} doit être un entier positif.")
                if not isinstance(config.get("phoneme_id_map"), dict) or not config.get("phoneme_id_map"):
                    result["errors"].append(f"Configuration Piper invalide ({config_file}) : phoneme_id_map doit être un objet non vide.")
        if "config.json" in found and config_file != "config.json":
            result["warnings"].append("config.json est détecté comme fichier complémentaire; Piper utilise le fichier jumelé au modèle (.onnx.json).")

    if not all(dependencies.values()):
        missing_modules = [name for name, available in dependencies.items() if not available]
        result["warnings"].append("Dépendance(s) moteur manquante(s) : " + ", ".join(missing_modules) + ".")
    result["missingFiles"] = missing
    if result["errors"]:
        result["status"] = "incompatible"
    elif missing:
        result["status"] = "incomplete"
    elif all(dependencies.values()):
        result["status"] = "ready_to_load"
    else:
        result["status"] = "incompatible"
    return result


class EngineAdapter:
    """Lifecycle contract implemented independently by each inference engine."""
    engine_id = ""

    def load(self, inspection: dict[str, Any]) -> None:
        raise NotImplementedError

    def transcribe(self, audio_path: str, language: str | None, task: str) -> dict[str, Any]:
        raise RuntimeError("La transcription n’est pas prise en charge par ce moteur.")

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


ENGINE_ADAPTERS: dict[str, type[EngineAdapter]] = {
    FASTER_WHISPER_ID: FasterWhisperAdapter,
    PIPER_ID: PiperAdapter,
}


class ModelRuntime:
    def __init__(self) -> None:
        self.adapter: EngineAdapter | None = None
        self.path: str | None = None
        self.engine: str | None = None

    @property
    def model(self):
        return getattr(self.adapter, "model", getattr(self.adapter, "voice", None))

    def load(self, model_path: str) -> dict[str, Any]:
        inspected = inspect_model(model_path)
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
        adapter = adapter_type()
        adapter.load(inspected)
        self.adapter, self.path, self.engine = adapter, resolved, inspected["engine"]
        result = {"status": "loaded", "path": resolved, "alreadyLoaded": False, "engine": self.engine, "device": "cpu"}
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
                response = inspect_model(str(request.get("path", "")))
            elif command == "load":
                response = runtime.load(str(request.get("path", "")))
            elif command == "transcribe":
                response = runtime.transcribe(str(request.get("audioPath", "")), request.get("language"), request.get("task", "transcribe"))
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
            print(json.dumps({"ok": False, "error": str(exc), "type": type(exc).__name__}, ensure_ascii=False), flush=True)
    runtime.unload()
    return 0


if __name__ == "__main__":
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
            print(json.dumps({
                "ok": True,
                "fasterWhisper": getattr(faster_whisper, "__version__", "installed"),
                "ctranslate2": ctranslate2.__version__,
                "piper": getattr(piper_tts, "__version__", "installed"),
                "onnxruntime": onnxruntime.__version__,
            }))
            raise SystemExit(0)
        except Exception as exc:
            print(f"Runtime local incomplet : {exc}", file=sys.stderr)
            raise SystemExit(1)
    print("Usage: voxora_engine.py --worker | --inspect MODEL_DIR | --doctor", file=sys.stderr)
    raise SystemExit(2)
