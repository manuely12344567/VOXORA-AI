import json
import os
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

    def test_scans_complete_folder_and_reports_actual_files_and_size(self):
        result = inspect_model(str(self.root))
        self.assertEqual(result["engine"], "faster-whisper")
        self.assertIn("model.bin", result["detectedFiles"])
        self.assertEqual(result["missingFiles"], [])
        self.assertGreater(result["totalBytes"], 0)
        self.assertTrue(all(item["readable"] for item in result["files"]))
        # Placeholder byte files are never considered loaded/operational.
        self.assertNotIn("loaded", result["status"])

    def test_reports_missing_weights_and_tokenizer_components(self):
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

    def test_rejects_invalid_json_as_incompatible(self):
        (self.root / "tokenizer.json").write_text("not json", encoding="utf-8")
        result = inspect_model(str(self.root))
        self.assertEqual(result["status"], "incompatible")
        self.assertTrue(any("tokenizer.json" in error for error in result["errors"]))

    def test_rejects_non_directory(self):
        result = inspect_model(str(self.root / "missing"))
        self.assertEqual(result["status"], "incomplete")
        self.assertTrue(result["errors"])


if __name__ == "__main__":
    unittest.main()
