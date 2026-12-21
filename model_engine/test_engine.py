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
        (self.root / "model.bin").write_bytes(b"not a real model; inspection is not a load test")
        (self.root / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
        (self.root / "vocabulary.json").write_text('{"hello":0}', encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_scans_complete_faster_whisper_folder(self):
        result = inspect_model(str(self.root))
        self.assertEqual(result["engine"], "faster-whisper")
        self.assertEqual(result["category"], "ASR")
        self.assertIn("model.bin", result["detectedFiles"])
        self.assertEqual(result["missingFiles"], [])
        self.assertGreater(result["totalBytes"], 0)
        self.assertTrue(all(item["readable"] for item in result["files"]))
        # Placeholder bytes are never considered loaded/operational.
        self.assertNotEqual(result["status"], "loaded")

    def test_reports_missing_faster_whisper_files(self):
        (self.root / "model.bin").unlink()
        (self.root / "tokenizer.json").unlink()
        result = inspect_model(str(self.root))
        self.assertEqual(result["status"], "incomplete")
        self.assertIn("model.bin", result["missingFiles"])
        self.assertIn("tokenizer.json", result["missingFiles"])

    def test_detects_unreadable_file_even_when_tests_run_as_root(self):
        model = self.root / "model.bin"
        model.chmod(0)
        try:
            result = inspect_model(str(self.root))
            self.assertEqual(result["status"], "incompatible")
            self.assertTrue(any("illisible" in error for error in result["errors"]))
        finally:
            model.chmod(0o600)

    def test_rejects_invalid_faster_whisper_json(self):
        (self.root / "tokenizer.json").write_text("not json", encoding="utf-8")
        result = inspect_model(str(self.root))
        self.assertEqual(result["status"], "incompatible")
        self.assertTrue(any("tokenizer.json" in error for error in result["errors"]))

    def test_detects_piper_voice_and_uses_onnx_sidecar_as_config(self):
        piper = Path(self.temp.name) / "piper-fr"
        piper.mkdir()
        (piper / "model.onnx").write_bytes(b"placeholder ONNX bytes, not an inference test")
        (piper / "model.onnx.json").write_text(
            '{"audio":{"sample_rate":22050},"espeak":{"voice":"fr-fr"},'
            '"num_symbols":10,"num_speakers":1,"phoneme_id_map":{"a":[1]}}',
            encoding="utf-8",
        )
        (piper / "config.json").write_text('{"description":"optional extra file"}', encoding="utf-8")
        result = inspect_model(str(piper))
        self.assertEqual(result["engine"], "piper")
        self.assertEqual(result["category"], "TTS")
        self.assertEqual(result["modelFile"], "model.onnx")
        self.assertEqual(result["configFile"], "model.onnx.json")
        self.assertEqual(result["missingFiles"], [])
        self.assertTrue(any("config.json" in warning for warning in result["warnings"]))
        self.assertNotEqual(result["status"], "loaded")

    def test_reports_missing_piper_sidecar(self):
        piper = Path(self.temp.name) / "piper-incomplete"
        piper.mkdir()
        (piper / "model.onnx").write_bytes(b"placeholder ONNX bytes")
        result = inspect_model(str(piper))
        self.assertEqual(result["engine"], "piper")
        self.assertEqual(result["category"], "TTS")
        self.assertEqual(result["missingFiles"], ["model.onnx.json"])

    def test_detects_invalid_piper_config_keys(self):
        piper = Path(self.temp.name) / "piper-bad-config"
        piper.mkdir()
        (piper / "model.onnx").write_bytes(b"placeholder ONNX bytes")
        (piper / "model.onnx.json").write_text('{"audio":{}}', encoding="utf-8")
        result = inspect_model(str(piper))
        self.assertEqual(result["status"], "incompatible")
        self.assertTrue(any("Configuration Piper incomplète" in error for error in result["errors"]))

    def test_rejects_non_directory(self):
        result = inspect_model(str(self.root / "missing"))
        self.assertEqual(result["status"], "incomplete")
        self.assertTrue(result["errors"])


if __name__ == "__main__":
    unittest.main()
