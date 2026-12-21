#!/usr/bin/env python3
"""Local JSON-lines worker for model inspection and CPU Faster-Whisper inference.

The worker deliberately performs no model downloads. A model must be a complete,
local CTranslate2/Faster-Whisper directory before it can be loaded.
"""
from __future__ import annotations

import gc
import importlib.util
import json
import os
import stat
import sys
from pathlib import Path
from typing import Any

ENGINE_ID = "faster-whisper"
REQUIRED_FILES = ("config.json", "model.bin", "tokenizer.json")
VOCABULARY_GLOBS = ("vocabulary.*",)
OPTIONAL_JSON_FILES = ("preprocessor_config.json",)


def _is_readable_file(path: Path) -> tuple[bool, str | None]:
    try:
        info = path.stat()
        if not stat.S_ISREG(info.st_mode):
            return False, "not a regular file"
        if info.st_size <= 0:
            return False, "empty file"
        # Check permission bits as well as opening the file; tests and users may
        # run as an administrator/root, which otherwise bypasses unreadable bits.
        if info.st_mode & (stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH) == 0:
            return False, "no read permission bits"
        with path.open("rb") as stream:
            stream.read(1)
            stream.seek(max(0, info.st_size - 1))
            stream.read(1)
        return True, None
    except OSError as exc:
        return False, str(exc)


def _parse_json(path: Path) -> str | None:
    try:
        with path.open("r", encoding="utf-8") as stream:
            value = json.load(stream)
        if not isinstance(value, dict):
            return "expected a JSON object"
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        return str(exc)
    return None


def inspect_model(model_path: str) -> dict[str, Any]:
    root = Path(model_path).expanduser()
    result: dict[str, Any] = {
        "engine": ENGINE_ID,
        "category": "ASR",
        "path": str(root.resolve(strict=False)),
        "status": "incomplete",
        "totalBytes": 0,
        "files": [],
        "detectedFiles": [],
        "missingFiles": [],
        "errors": [],
        "warnings": [],
        "dependencies": {"faster_whisper": False, "ctranslate2": False},
    }
    if root.is_symlink() or not root.exists() or not root.is_dir():
        result["errors"].append("Le chemin sélectionné n’est pas un dossier local accessible.")
        return result

    found: dict[str, Path] = {}
    listed: list[dict[str, Any]] = []
    try:
        for current, dirs, names in os.walk(root, followlinks=False):
            dirs[:] = [name for name in dirs if not (Path(current) / name).is_symlink()]
            for name in names:
                path = Path(current) / name
                if path.is_symlink():
                    result["errors"].append(f"Lien symbolique refusé : {path.relative_to(root)}")
                    continue
                relative = path.relative_to(root).as_posix()
                try:
                    size = path.stat().st_size
                except OSError as exc:
                    size = 0
                    result["errors"].append(f"Impossible de lire les informations de {relative} : {exc}")
                readable, reason = _is_readable_file(path)
                record = {"path": relative, "size": size, "readable": readable}
                if reason:
                    record["error"] = reason
                listed.append(record)
                result["totalBytes"] += size
                if relative not in found:
                    found[relative] = path
    except OSError as exc:
        result["errors"].append(f"Impossible d’examiner le dossier : {exc}")

    result["files"] = sorted(listed, key=lambda item: item["path"].lower())
    result["detectedFiles"] = [item["path"] for item in result["files"]]

    missing = []
    for filename in REQUIRED_FILES:
        if filename not in found:
            missing.append(filename)
        else:
            item = next(entry for entry in listed if entry["path"] == filename)
            if not item["readable"]:
                result["errors"].append(f"Fichier illisible : {filename} ({item.get('error', 'erreur inconnue')}).")
    vocabulary = [name for name in found if any(Path(name).match(pattern) for pattern in VOCABULARY_GLOBS)]
    if not vocabulary:
        missing.append("vocabulary.*")
    result["missingFiles"] = missing

    for filename in ("config.json", "tokenizer.json", *OPTIONAL_JSON_FILES):
        path = found.get(filename)
        if path is None:
            continue
        error = _parse_json(path)
        if error:
            result["errors"].append(f"JSON invalide ({filename}) : {error}")

    for module in result["dependencies"]:
        result["dependencies"][module] = importlib.util.find_spec(module) is not None
    if not all(result["dependencies"].values()):
        result["warnings"].append("Le runtime Faster-Whisper/CTranslate2 n’est pas disponible dans cet environnement.")

    if result["errors"]:
        result["status"] = "incompatible"
    elif missing:
        result["status"] = "incomplete"
    elif all(result["dependencies"].values()):
        result["status"] = "ready_to_load"
    else:
        result["status"] = "incompatible"
    return result


class EngineAdapter:
    """Minimal lifecycle contract; each inference engine gets its own adapter."""
    engine_id = ""

    def load(self, model_path: str) -> None:
        raise NotImplementedError

    def transcribe(self, audio_path: str, language: str | None, task: str) -> dict[str, Any]:
        raise NotImplementedError

    def unload(self) -> None:
        raise NotImplementedError


class FasterWhisperAdapter(EngineAdapter):
    engine_id = ENGINE_ID

    def __init__(self) -> None:
        self.model = None
        self.path: str | None = None

    def load(self, model_path: str) -> None:
        from faster_whisper import WhisperModel

        # CPU/int8 is intentional for the project's Windows i5 / 8 GB target.
        self.model = WhisperModel(
            model_path,
            device="cpu",
            compute_type="int8",
            cpu_threads=max(1, min(os.cpu_count() or 1, 4)),
            num_workers=1,
            local_files_only=True,
        )
        self.path = model_path

    def transcribe(self, audio_path: str, language: str | None, task: str) -> dict[str, Any]:
        if self.model is None:
            raise RuntimeError("Aucun modèle n’est chargé.")
        if task not in {"transcribe", "translate"}:
            raise RuntimeError("La tâche doit être transcribe ou translate.")
        segments, info = self.model.transcribe(audio_path, language=language or None, task=task, beam_size=1, vad_filter=True)
        # Iterating the generator is necessary: this performs actual inference.
        output = [{"start": float(segment.start), "end": float(segment.end), "text": segment.text} for segment in segments]
        return {
            "status": "usable",
            "path": self.path,
            "language": info.language,
            "languageProbability": float(info.language_probability),
            "duration": float(info.duration),
            "segments": output,
            "text": "".join(segment["text"] for segment in output).strip(),
        }

    def unload(self) -> None:
        self.model = None
        self.path = None
        gc.collect()


# Future engines can register their own detector, validator and lifecycle adapter.
ENGINE_ADAPTERS: dict[str, type[EngineAdapter]] = {ENGINE_ID: FasterWhisperAdapter}


class ModelRuntime:
    def __init__(self) -> None:
        self.adapter: EngineAdapter | None = None
        self.path: str | None = None

    @property
    def model(self):
        return getattr(self.adapter, "model", None)

    def load(self, model_path: str) -> dict[str, Any]:
        inspected = inspect_model(model_path)
        if inspected["status"] != "ready_to_load":
            raise RuntimeError("Modèle non prêt : " + "; ".join(inspected["errors"] + inspected["missingFiles"] + inspected["warnings"]))
        resolved = inspected["path"]
        if self.adapter is not None:
            if self.path == resolved:
                return {"status": "loaded", "path": self.path, "alreadyLoaded": True, "engine": self.adapter.engine_id}
            raise RuntimeError("Un autre modèle est déjà chargé. Déchargez-le avant d’en charger un autre.")

        adapter_type = ENGINE_ADAPTERS.get(inspected["engine"])
        if adapter_type is None:
            raise RuntimeError(f"Moteur non pris en charge : {inspected['engine']}")
        adapter = adapter_type()
        adapter.load(resolved)
        # Store the adapter only after native initialization succeeds.
        self.adapter = adapter
        self.path = resolved
        return {"status": "loaded", "path": resolved, "alreadyLoaded": False, "engine": adapter.engine_id, "device": "cpu", "computeType": "int8"}

    def transcribe(self, audio_path: str, language: str | None = None, task: str = "transcribe") -> dict[str, Any]:
        if self.adapter is None:
            raise RuntimeError("Aucun modèle n’est chargé.")
        audio = Path(audio_path).expanduser()
        if not audio.is_file() or not _is_readable_file(audio)[0]:
            raise RuntimeError("Le fichier audio de test est absent, vide ou illisible.")
        return self.adapter.transcribe(str(audio), language, task)

    def unload(self) -> dict[str, Any]:
        if self.adapter is None:
            return {"status": "unloaded", "alreadyUnloaded": True}
        self.adapter.unload()
        self.adapter = None
        self.path = None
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
            elif command == "unload":
                response = runtime.unload()
            elif command == "shutdown":
                runtime.unload()
                print(json.dumps({"ok": True, "status": "stopped"}), flush=True)
                return 0
            else:
                raise ValueError(f"Commande inconnue : {command}")
            print(json.dumps({"ok": True, "result": response}, ensure_ascii=False), flush=True)
        except Exception as exc:  # Keep the protocol alive and report inference failures.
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
            print(json.dumps({"ok": True, "fasterWhisper": getattr(faster_whisper, "__version__", "installed"), "ctranslate2": ctranslate2.__version__}))
            raise SystemExit(0)
        except Exception as exc:
            print(f"Runtime Faster-Whisper incomplet : {exc}", file=sys.stderr)
            raise SystemExit(1)
    print("Usage: voxora_engine.py --worker | --inspect MODEL_DIR | --doctor", file=sys.stderr)
    raise SystemExit(2)
