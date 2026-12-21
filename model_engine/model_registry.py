"""Generic local model inventory with pluggable architecture validators.

The inventory layer knows files, sizes, hashes, and paths. Family adapters own
architecture detection and compatibility rules; unknown folders remain unknown.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import stat
import uuid
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

MANIFEST_NAMESPACE = uuid.UUID("75b44470-63cc-4432-9b8b-05dc080b5a63")


class ModelFamilyAdapter(ABC):
    """Extension point: register adapters without changing generic scanning."""
    engine: str
    architecture: str
    category: str
    dependencies: tuple[str, ...] = ()

    @abstractmethod
    def detect(self, files: dict[str, Path], root: Path) -> bool:
        """Return True only when evidence positively identifies this family."""

    @abstractmethod
    def validate(self, files: dict[str, Path], root: Path) -> dict[str, Any]:
        """Return required, optional, modelFile, configFile, errors and warnings."""


class FasterWhisperFamily(ModelFamilyAdapter):
    engine = "faster-whisper"
    architecture = "whisper-ctranslate2"
    category = "ASR"
    dependencies = ("faster_whisper", "ctranslate2")

    def detect(self, files: dict[str, Path], root: Path) -> bool:
        names = {Path(name).name.lower() for name in files}
        config = _read_json_by_basename(files, "config.json") or {}
        model_type = str(config.get("model_type", "")).lower()
        has_vocabulary = any(name.startswith("vocabulary.") for name in names)
        has_fw_files = "model.bin" in names and "config.json" in names and (model_type == "whisper" or has_vocabulary or "tokenizer.json" in names)
        has_fw_components = "config.json" in names and has_vocabulary and ("tokenizer.json" in names or model_type == "whisper")
        return has_fw_files or has_fw_components

    def validate(self, files: dict[str, Path], root: Path) -> dict[str, Any]:
        names = {Path(name).name.lower(): name for name in files}
        model = names.get("model.bin", "model.bin")
        config = names.get("config.json", "config.json")
        tokenizer = names.get("tokenizer.json", "tokenizer.json")
        vocabulary = sorted(name for name in files if Path(name).name.lower().startswith("vocabulary."))
        required = [config, model, tokenizer]
        if not vocabulary:
            required.append("vocabulary.txt (ou vocabulary.json)")
        optional = sorted(name for name in ("preprocessor_config.json", "added_tokens.json", "normalizer.json") if name in names)
        missing = [name for name in required if name not in files and not (name.startswith("vocabulary.") and not vocabulary)]
        # Compatibility with legacy callers: vocabulary wildcard is reported as the expected list.
        if not vocabulary and "vocabulary.txt (ou vocabulary.json)" in missing:
            missing[missing.index("vocabulary.txt (ou vocabulary.json)")] = "vocabulary.txt ou vocabulary.json"
        errors = []
        for candidate in (config, tokenizer):
            if candidate in files:
                try:
                    with _file_path(files[candidate]).open("r", encoding="utf-8") as stream:
                        if not isinstance(json.load(stream), dict):
                            errors.append(f"Configuration JSON invalide : {candidate} doit être un objet JSON.")
                except (OSError, UnicodeError, json.JSONDecodeError) as exc:
                    errors.append(f"JSON invalide ({candidate}) : {exc}")
        return {"requiredFiles": required, "optionalFiles": optional, "missingFiles": missing,
                "modelFile": model, "configFile": config, "errors": errors, "warnings": []}


class TransformersMarianAdapter(ModelFamilyAdapter):
    engine = "transformers"
    architecture = "marian-mt"
    category = "Translation"
    dependencies = ("transformers", "torch", "sentencepiece")
    WEIGHTS = ("model.safetensors", "pytorch_model.bin")

    def detect(self, files: dict[str, Path], root: Path) -> bool:
        basenames = {Path(name).name.lower() for name in files}
        config = _read_json_by_basename(files, "config.json")
        configured_architectures = (config or {}).get("architectures", [])
        if not isinstance(configured_architectures, list):
            configured_architectures = [configured_architectures] if isinstance(configured_architectures, str) else []
        architecture = " ".join(str(item).lower() for item in configured_architectures)
        model_type = str((config or {}).get("model_type", "")).lower()
        return model_type == "marian" or "marian" in architecture or (
            "source.spm" in basenames and "target.spm" in basenames
            and any(name in basenames for name in (*self.WEIGHTS, "model.safetensors.index.json", "pytorch_model.bin.index.json"))
        )

    def validate(self, files: dict[str, Path], root: Path) -> dict[str, Any]:
        basenames = {Path(name).name.lower(): name for name in files}
        required = ["config.json", "source.spm", "target.spm", "vocab.json"]
        weight_files = [name for name in files if Path(name).name.lower() in self.WEIGHTS]
        index_files = [name for name in files if Path(name).name.lower() in ("model.safetensors.index.json", "pytorch_model.bin.index.json")]
        chosen_weight = next(iter(weight_files), next(iter(index_files), None))
        if chosen_weight:
            required.append(chosen_weight)
        errors: list[str] = []
        missing = [name for name in required if name not in basenames]
        if not weight_files and not index_files:
            missing.append("model.safetensors ou pytorch_model.bin")
            if any(Path(name).suffix.lower() in (".safetensors", ".bin", ".pt", ".pth", ".gguf", ".ckpt") for name in files):
                errors.append("Format de poids présent mais non pris en charge pour MarianMT; attendu model.safetensors ou pytorch_model.bin.")
        if "vocab.json" not in basenames:
            # Some Transformers revisions store the tokenizer in tokenizer.json.
            if "tokenizer.json" in basenames:
                required.remove("vocab.json")
                required.append("vocab.json ou tokenizer.json")
                missing = [item for item in missing if item != "vocab.json"]
            elif "vocab.json" not in missing:
                missing.append("vocab.json")
        if index_files:
            for index_path in index_files:
                try:
                    index = json.loads(_file_path(files[index_path]).read_text(encoding="utf-8"))
                    shards = sorted(set((index.get("weight_map") or {}).values()))
                    for shard in shards:
                        if shard not in files:
                            missing.append(shard)
                except (OSError, UnicodeError, json.JSONDecodeError, AttributeError) as exc:
                    errors.append(f"Index de poids invalide ({index_path}) : {exc}")
        if "config.json" in basenames:
            try:
                config = json.loads(_file_path(files[basenames["config.json"]]).read_text(encoding="utf-8"))
                if not isinstance(config, dict) or str(config.get("model_type", "")).lower() != "marian":
                    errors.append("L’architecture config.json n’est pas déclarée Marian; sélectionnez un adaptateur compatible.")
            except (OSError, UnicodeError, json.JSONDecodeError) as exc:
                errors.append(f"JSON invalide (config.json) : {exc}")
        optional = sorted(name for name in files if Path(name).name.lower() in (
            "tokenizer_config.json", "special_tokens_map.json", "generation_config.json",
            "added_tokens.json", "tokenizer.json", "model.safetensors.index.json", "pytorch_model.bin.index.json",
        ) or Path(name).name.lower().startswith("model-") and Path(name).suffix.lower() in (".safetensors", ".bin"))
        required_present = [name for name in required if name in files]
        model_file = next(iter(weight_files), next(iter(index_files), "model.safetensors or pytorch_model.bin"))
        return {"requiredFiles": required, "optionalFiles": optional, "missingFiles": sorted(set(missing)),
                "modelFile": model_file, "configFile": basenames.get("config.json", "config.json"),
                "errors": errors, "warnings": []}


class PiperONNXAdapter(ModelFamilyAdapter):
    engine = "piper-onnxruntime"
    architecture = "piper-onnx"
    category = "TTS"
    dependencies = ("piper_tts", "onnxruntime")

    def detect(self, files: dict[str, Path], root: Path) -> bool:
        lower = {name.lower(): name for name in files}
        for candidate in lower:
            if not candidate.endswith(".onnx.json"):
                continue
            config = _read_json_by_basename(files, Path(candidate).name)
            if config and any(key in config for key in ("espeak", "phoneme_id_map", "num_symbols", "num_speakers")):
                return True
        return False

    def validate(self, files: dict[str, Path], root: Path) -> dict[str, Any]:
        lower_names = {name.lower() for name in files}
        onnx = sorted((name for name in files if name.lower().endswith(".onnx") and f"{name.lower()}.json" in lower_names), key=lambda name: (Path(name).name.lower() != "model.onnx", name.lower()))
        sidecars = sorted(name for name in files if name.lower().endswith(".onnx.json"))
        onnx_files = sorted((name for name in files if name.lower().endswith(".onnx")), key=lambda name: (Path(name).name.lower() != "model.onnx", name.lower()))
        model = onnx[0] if onnx else next((name[:-5] for name in sidecars), onnx_files[0] if onnx_files else "model.onnx")
        config = f"{model}.json"
        required = [model, config]
        missing = [name for name in required if name not in files]
        errors: list[str] = []
        if config in files:
            try:
                values = json.loads(_file_path(files[config]).read_text(encoding="utf-8"))
                if not isinstance(values, dict):
                    errors.append(f"Configuration Piper invalide ({config}) : attendu un objet JSON.")
                else:
                    for key in ("audio", "espeak", "num_symbols", "num_speakers", "phoneme_id_map"):
                        if key not in values:
                            errors.append(f"Configuration Piper incomplète ({config}) : champ absent {key}.")
                    audio = values.get("audio")
                    if not isinstance(audio, dict) or not isinstance(audio.get("sample_rate"), int) or audio.get("sample_rate", 0) <= 0:
                        errors.append(f"Configuration Piper invalide ({config}) : audio.sample_rate doit être un entier positif.")
            except (OSError, UnicodeError, json.JSONDecodeError) as exc:
                errors.append(f"Configuration Piper invalide ({config}) : {exc}")
        optional = sorted(name for name in files if Path(name).name.lower() in ("config.json", "metadata.json"))
        warnings = []
        if "config.json" in files and config != "config.json":
            warnings.append("config.json est un fichier complémentaire; Piper utilise le sidecar associé au fichier ONNX.")
        return {"requiredFiles": required, "optionalFiles": optional, "missingFiles": missing,
                "modelFile": model, "configFile": config, "errors": errors, "warnings": warnings}


class ModelRegistry:
    """Generic inventory plus registered architecture-specific validators."""

    def __init__(self, adapters: list[ModelFamilyAdapter] | None = None):
        self.adapters = adapters or [FasterWhisperFamily(), TransformersMarianAdapter(), PiperONNXAdapter()]

    def register(self, adapter: ModelFamilyAdapter) -> None:
        if any(item.engine == adapter.engine for item in self.adapters):
            raise ValueError(f"Un adaptateur est déjà enregistré pour le moteur {adapter.engine}.")
        self.adapters.append(adapter)

    def inspect(self, model_path: str, adapter_hint: str | None = None, category_hint: str | None = None) -> dict[str, Any]:
        root = Path(model_path).expanduser()
        if root.is_symlink() or not root.exists() or not root.is_dir():
            result = self._unknown(root, ["Dossier invalide : le chemin sélectionné n’est pas un dossier local accessible."])
            result["status"] = "incomplete"
            return result
        files, scan_errors = self._scan(root)
        if adapter_hint:
            adapter_hint = {"piper": "piper-onnxruntime", "marianmt": "transformers"}.get(adapter_hint.lower(), adapter_hint)
            adapter = next((item for item in self.adapters if item.engine == adapter_hint or item.architecture == adapter_hint), None)
            if adapter is None:
                return self._unknown(root, [f"Adaptateur inconnu : {adapter_hint}."] , files, scan_errors)
        else:
            matches = [item for item in self.adapters if item.detect(files, root)]
            if len(matches) != 1:
                errors = (["Architecture inconnue : aucun adaptateur n’a identifié ce dossier. Choisissez explicitement un moteur pris en charge ou ajoutez un adaptateur."] if not matches else
                          ["Architecture ambiguë : plusieurs adaptateurs correspondent. Choisissez explicitement le moteur."])
                return self._unknown(root, errors, files, scan_errors)
            adapter = matches[0]
        if category_hint and category_hint not in ("auto", "all") and adapter.category.lower() != category_hint.lower():
            return self._unknown(root, [f"Groupe incompatible : l’adaptateur détecté est {adapter.category}, mais le groupe demandé est {category_hint}. Choisissez le groupe correspondant ou vérifiez le modèle."] , files, scan_errors)
        specifics = adapter.validate(files, root)
        all_errors = [*scan_errors, *specifics["errors"]]
        dependencies = {name: importlib.util.find_spec(name) is not None for name in adapter.dependencies}
        missing_runtime = [name for name, available in dependencies.items() if not available]
        warnings = list(specifics["warnings"])
        if missing_runtime:
            all_errors.append("Moteur manquant : dépendance(s) absente(s) " + ", ".join(missing_runtime) + ". Installez le runtime VOXORA correspondant.")
        missing = list(dict.fromkeys(specifics["missingFiles"]))
        for item in files.values():
            if not item["readable"]:
                all_errors.append(f"Fichier illisible ou vide : {item['path']} ({item.get('error', 'accès impossible')}).")
        if all_errors:
            status = "incompatible" if not missing else "incomplete"
        else:
            status = "ready_to_load"
        config_values = _read_json_by_basename(files, Path(specifics["configFile"]).name) or {}
        model_id = str(uuid.uuid5(MANIFEST_NAMESPACE, str(root.resolve(strict=False))))
        version = str(config_values.get("model_version") or config_values.get("_commit_hash") or config_values.get("version") or "unknown")
        license_value = str(config_values.get("license") or "unknown")
        inventory = [{"path": item["path"], "size": item["size"], "readable": item["readable"],
                      "extension": item["extension"], "role": item["role"], "sha256": item.get("sha256"),
                      **({"error": item["error"]} if item.get("error") else {})} for item in files.values()]
        hashes: dict[str, list[str]] = {}
        for item in inventory:
            if item["sha256"]:
                hashes.setdefault(item["sha256"], []).append(item["path"])
        duplicate_files = [sorted(paths, key=str.lower) for paths in hashes.values() if len(paths) > 1]
        optional_files = list(specifics["optionalFiles"])
        manifest = {
            "id": model_id, "name": root.name or "Modèle local", "category": adapter.category,
            "architecture": adapter.architecture, "engine": adapter.engine, "modelVersion": version,
            "minimumEngineVersion": None, "maximumEngineVersion": None,
            "path": str(root.resolve(strict=False)), "files": inventory,
            "requiredFiles": specifics["requiredFiles"], "optionalFiles": optional_files,
            "totalBytes": sum(item["size"] for item in inventory), "duplicateFiles": duplicate_files,
            "license": license_value, "validationStatus": status, "loadStatus": "not_loaded",
        }
        return {
            "id": model_id, "name": root.name or "Modèle local", "engine": adapter.engine,
            "architecture": adapter.architecture, "category": adapter.category,
            "path": manifest["path"], "modelVersion": version, "minimumEngineVersion": None,
            "maximumEngineVersion": None, "license": license_value, "manifest": manifest,
            "status": status, "totalBytes": manifest["totalBytes"], "files": inventory,
            "detectedFiles": [item["path"] for item in inventory],
            "missingFiles": missing, "requiredFiles": specifics["requiredFiles"],
            "optionalFiles": optional_files, "duplicateFiles": duplicate_files,
            "errors": all_errors, "warnings": warnings, "dependencies": dependencies,
            "modelFile": specifics["modelFile"], "configFile": specifics["configFile"],
        }

    def _scan(self, root: Path) -> tuple[dict[str, dict[str, Any]], list[str]]:
        files: dict[str, dict[str, Any]] = {}
        errors: list[str] = []
        def walk_error(exc: OSError) -> None:
            errors.append(f"Impossible de parcourir un sous-dossier : {exc}")

        try:
            for current, dirs, names in os.walk(root, followlinks=False, onerror=walk_error):
                retained_dirs = []
                for directory in sorted(dirs, key=str.lower):
                    directory_path = Path(current) / directory
                    if directory_path.is_symlink():
                        errors.append(f"Lien symbolique refusé : {directory_path.relative_to(root).as_posix()}.")
                    else:
                        retained_dirs.append(directory)
                dirs[:] = retained_dirs
                for name in sorted(names, key=str.lower):
                    path = Path(current) / name
                    relative = path.relative_to(root).as_posix()
                    if path.is_symlink():
                        errors.append(f"Lien symbolique refusé : {relative}.")
                        continue
                    try:
                        info = path.stat()
                        readable = stat.S_ISREG(info.st_mode) and info.st_size > 0 and bool(info.st_mode & (stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH))
                        reason = None if readable else ("fichier vide" if info.st_size == 0 else "fichier non régulier ou sans droit de lecture")
                        digest = None
                        if readable:
                            hasher = hashlib.sha256()
                            with path.open("rb") as stream:
                                for block in iter(lambda: stream.read(1024 * 1024), b""):
                                    hasher.update(block)
                            digest = hasher.hexdigest()
                    except OSError as exc:
                        info = None
                        readable, reason, digest = False, str(exc), None
                    files[relative] = {
                        "path": relative, "size": info.st_size if info else 0,
                        "readable": readable, "extension": path.suffix.lower(),
                        "role": _file_role(path), "sha256": digest,
                        "path_abs": str(path),
                        **({"error": reason} if reason else {}),
                    }
        except OSError as exc:
            errors.append(f"Impossible de parcourir le dossier : {exc}")
        return files, errors

    @staticmethod
    def _unknown(root: Path, errors: list[str], files: dict[str, dict[str, Any]] | None = None, scan_errors: list[str] | None = None) -> dict[str, Any]:
        inventory = [{key: value for key, value in item.items() if key != "path_abs"} for item in (files or {}).values()]
        model_id = str(uuid.uuid5(MANIFEST_NAMESPACE, str(root.resolve(strict=False))))
        file_hashes: dict[str, list[str]] = {}
        for item in inventory:
            if item.get("sha256"):
                file_hashes.setdefault(item["sha256"], []).append(item["path"])
        duplicate_files = [sorted(paths, key=str.lower) for paths in file_hashes.values() if len(paths) > 1]
        manifest = {
            "id": model_id, "name": root.name or "Modèle local", "category": "Inconnu",
            "architecture": "unknown", "engine": "unknown", "modelVersion": "unknown",
            "minimumEngineVersion": None, "maximumEngineVersion": None,
            "path": str(root.resolve(strict=False)), "files": inventory, "requiredFiles": [],
            "optionalFiles": [], "totalBytes": sum(item["size"] for item in inventory),
            "duplicateFiles": duplicate_files, "license": "unknown",
            "validationStatus": "incompatible", "loadStatus": "not_loaded",
        }
        return {
            "id": model_id, "name": root.name or "Modèle local", "engine": "unknown", "architecture": "unknown",
            "category": "Inconnu", "path": manifest["path"], "modelVersion": "unknown",
            "minimumEngineVersion": None, "maximumEngineVersion": None, "license": "unknown",
            "manifest": manifest, "status": "incompatible", "totalBytes": manifest["totalBytes"],
            "files": inventory, "detectedFiles": [x["path"] for x in inventory], "missingFiles": [],
            "requiredFiles": [], "optionalFiles": [], "duplicateFiles": duplicate_files,
            "errors": [*(scan_errors or []), *errors], "warnings": ["Sélection manuelle de l’architecture requise; aucun statut compatible n’est attribué automatiquement."],
            "dependencies": {}, "modelFile": None, "configFile": None,
        }


def _file_path(value: Any) -> Path:
    return Path(value["path_abs"]) if isinstance(value, dict) and value.get("path_abs") else Path(value)


def _read_json_by_basename(files: dict[str, Any], basename: str) -> dict[str, Any] | None:
    match = next((value for name, value in files.items() if Path(name).name.lower() == basename.lower()), None)
    if not match:
        return None
    try:
        result = json.loads(Path(match["path_abs"]).read_text(encoding="utf-8")) if match.get("path_abs") else None
        return result if isinstance(result, dict) else None
    except (OSError, UnicodeError, json.JSONDecodeError):
        return None


def _file_role(path: Path) -> str:
    name = path.name.lower()
    if name.endswith(".onnx") or name.endswith((".bin", ".safetensors", ".pt", ".pth")):
        return "weights"
    if name.endswith((".json", ".yaml", ".yml", ".toml")):
        if "tokenizer" in name or "special_tokens" in name:
            return "tokenizer_config"
        if "config" in name or name.endswith((".yaml", ".yml", ".toml")):
            return "configuration"
    if name.endswith((".spm", ".model", ".vocab", ".txt", ".tiktoken")) or "vocab" in name:
        return "tokenizer_or_vocabulary"
    if name.endswith((".index.json", ".manifest")):
        return "weight_index"
    return "other"
