from pathlib import Path
import tempfile
import unittest

from voxora_engine import inspect_model


class ModelInspectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "faster-whisper-base.en"
        self.root.mkdir()
        (self.root / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
        (self.root / "model.bin").write_bytes(b"fixture weights; not used for inference")
        (self.root / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
        (self.root / "vocabulary.txt").write_text("hello\n", encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_scans_faster_whisper_without_claiming_it_is_loaded(self):
        result = inspect_model(str(self.root))
        self.assertEqual(result["engine"], "faster-whisper")
        self.assertEqual(result["category"], "ASR")
        self.assertEqual(result["architecture"], "whisper-ctranslate2")
        self.assertIn("model.bin", result["detectedFiles"])
        self.assertEqual(result["missingFiles"], [])
        self.assertGreater(result["totalBytes"], 0)
        self.assertTrue(all(item["readable"] for item in result["files"]))
        self.assertRegex(next(f for f in result["files"] if f["path"] == "model.bin")["sha256"], r"^[a-f0-9]{64}$")
        self.assertEqual(result["manifest"]["loadStatus"], "not_loaded")
        self.assertNotEqual(result["status"], "loaded")

    def test_reports_missing_faster_whisper_files_for_partial_folder(self):
        (self.root / "model.bin").unlink()
        (self.root / "tokenizer.json").unlink()
        result = inspect_model(str(self.root))
        self.assertEqual(result["engine"], "faster-whisper")
        self.assertEqual(result["status"], "incomplete")
        self.assertIn("model.bin", result["missingFiles"])
        self.assertIn("tokenizer.json", result["missingFiles"])

    def test_detects_unreadable_file_even_when_tests_run_as_root(self):
        model = self.root / "model.bin"
        model.chmod(0)
        try:
            result = inspect_model(str(self.root))
            self.assertTrue(any("illisible" in error.lower() for error in result["errors"]))
        finally:
            model.chmod(0o600)

    def test_does_not_assume_model_bin_alone_is_faster_whisper(self):
        folder = Path(self.temp.name) / "arbitrary-bin"
        folder.mkdir()
        (folder / "model.bin").write_bytes(b"unknown binary format")
        result = inspect_model(str(folder))
        self.assertEqual(result["engine"], "unknown")
        self.assertEqual(result["status"], "incompatible")

    def test_rejects_invalid_faster_whisper_json(self):
        (self.root / "tokenizer.json").write_text("not json", encoding="utf-8")
        result = inspect_model(str(self.root))
        self.assertTrue(any("tokenizer.json" in error for error in result["errors"]))

    def test_detects_piper_sidecar_and_inventory_fields(self):
        piper = Path(self.temp.name) / "siwis-medium"
        piper.mkdir()
        (piper / "fr_FR-siwis-medium.onnx").write_bytes(b"fixture ONNX bytes; not an inference test")
        (piper / "fr_FR-siwis-medium.onnx.json").write_text(
            '{"audio":{"sample_rate":22050},"espeak":{"voice":"fr-fr"},'
            '"num_symbols":10,"num_speakers":1,"phoneme_id_map":{"a":[1]}}', encoding="utf-8")
        result = inspect_model(str(piper))
        self.assertEqual(result["engine"], "piper-onnxruntime")
        self.assertEqual(result["category"], "TTS")
        self.assertEqual(result["modelFile"], "fr_FR-siwis-medium.onnx")
        self.assertEqual(result["configFile"], "fr_FR-siwis-medium.onnx.json")
        self.assertEqual(result["missingFiles"], [])
        self.assertEqual(result["manifest"]["requiredFiles"], ["fr_FR-siwis-medium.onnx", "fr_FR-siwis-medium.onnx.json"])
        self.assertNotEqual(result["manifest"]["loadStatus"], "loaded")

    def test_piper_missing_onnx_is_found_from_its_unique_sidecar(self):
        piper = Path(self.temp.name) / "piper-incomplete"
        piper.mkdir()
        (piper / "voice.onnx.json").write_text(
            '{"audio":{"sample_rate":22050},"espeak":{"voice":"fr-fr"},'
            '"num_symbols":10,"num_speakers":1,"phoneme_id_map":{"a":[1]}}', encoding="utf-8")
        result = inspect_model(str(piper))
        self.assertEqual(result["engine"], "piper-onnxruntime")
        self.assertIn("voice.onnx", result["missingFiles"])

    def test_piper_without_architecture_evidence_requires_explicit_adapter(self):
        piper = Path(self.temp.name) / "generic-onnx"
        piper.mkdir()
        (piper / "voice.onnx").write_bytes(b"opaque onnx")
        auto = inspect_model(str(piper))
        explicit = inspect_model(str(piper), "piper-onnxruntime")
        self.assertEqual(auto["engine"], "unknown")
        self.assertTrue(any("Architecture inconnue" in error for error in auto["errors"]))
        self.assertEqual(explicit["engine"], "piper-onnxruntime")
        self.assertIn("voice.onnx.json", explicit["missingFiles"])

    def test_rejects_invalid_piper_config_fields(self):
        piper = Path(self.temp.name) / "piper-bad-config"
        piper.mkdir()
        (piper / "model.onnx").write_bytes(b"fixture ONNX")
        (piper / "model.onnx.json").write_text('{"audio":{}}', encoding="utf-8")
        result = inspect_model(str(piper), "piper-onnxruntime")
        self.assertTrue(any("Configuration Piper incomplète" in error for error in result["errors"]))

    def test_selected_group_must_match_detected_architecture(self):
        result = inspect_model(str(self.root), category_hint="Translation")
        self.assertEqual(result["engine"], "unknown")
        self.assertEqual(result["status"], "incompatible")
        self.assertTrue(any("Groupe incompatible" in error for error in result["errors"]))

    def test_detects_marian_checkpoint_with_safetensors(self):
        folder = Path(self.temp.name) / "opus-mt-en-fr-safe"
        folder.mkdir()
        (folder / "config.json").write_text('{"model_type":"marian","architectures":["MarianMTModel"]}', encoding="utf-8")
        for name in ("model.safetensors", "source.spm", "target.spm", "vocab.json", "tokenizer_config.json", "generation_config.json"):
            (folder / name).write_bytes(("{}" if name.endswith(".json") else "fixture").encode())
        result = inspect_model(str(folder))
        self.assertEqual(result["engine"], "transformers")
        self.assertEqual(result["category"], "Translation")
        self.assertEqual(result["architecture"], "marian-mt")
        self.assertEqual(result["missingFiles"], [])
        self.assertIn("generation_config.json", result["optionalFiles"])
        self.assertIn("model.safetensors", result["requiredFiles"])

    def test_detects_marian_pytorch_checkpoint_and_missing_files(self):
        folder = Path(self.temp.name) / "opus-mt-incomplete"
        folder.mkdir()
        (folder / "config.json").write_text('{"model_type":"marian"}', encoding="utf-8")
        (folder / "pytorch_model.bin").write_bytes(b"fixture checkpoint")
        result = inspect_model(str(folder))
        self.assertEqual(result["engine"], "transformers")
        self.assertIn("source.spm", result["missingFiles"])
        self.assertIn("target.spm", result["missingFiles"])
        self.assertIn("vocab.json", result["missingFiles"])

    def test_rejects_unsupported_marian_weight_formats(self):
        folder = Path(self.temp.name) / "opus-unsupported"
        folder.mkdir()
        (folder / "config.json").write_text('{"model_type":"marian"}', encoding="utf-8")
        (folder / "weights.gguf").write_bytes(b"not a supported Marian checkpoint")
        result = inspect_model(str(folder))
        self.assertTrue(any("Format de poids présent mais non pris en charge" in error for error in result["errors"]))

    def test_hash_inventory_flags_duplicate_files(self):
        folder = Path(self.temp.name) / "duplicate-files"
        folder.mkdir()
        (folder / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
        (folder / "model.bin").write_bytes(b"same")
        (folder / "model-copy.bin").write_bytes(b"same")
        (folder / "tokenizer.json").write_text('{"version":1}', encoding="utf-8")
        (folder / "vocabulary.txt").write_text("vocab", encoding="utf-8")
        result = inspect_model(str(folder))
        self.assertIn(["model-copy.bin", "model.bin"], result["duplicateFiles"])

    def test_non_directory_is_reported_as_invalid_incomplete_input(self):
        result = inspect_model(str(self.root / "missing"))
        self.assertEqual(result["status"], "incomplete")
        self.assertTrue(any("Dossier invalide" in error for error in result["errors"]))


if __name__ == "__main__":
    unittest.main()
