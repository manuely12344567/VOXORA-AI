"""Checks simultaneous residency and ordered CPU execution for the three model roles."""
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

import voxora_engine as engine


class MultiModelPipelineTests(unittest.TestCase):
    def setUp(self):
        self.runtime = engine.ModelRuntime()
        self.inspections = {
            "asr": {"status": "ready_to_load", "path": "C:/models/whisper", "engine": engine.FASTER_WHISPER_ID, "totalBytes": 100},
            "mt": {"status": "ready_to_load", "path": "C:/models/marian", "engine": engine.TRANSFORMERS_ID, "totalBytes": 200},
            "tts": {"status": "ready_to_load", "path": "C:/models/piper", "engine": engine.PIPER_ID, "totalBytes": 50},
            "asr-other": {"status": "ready_to_load", "path": "C:/models/whisper-small", "engine": engine.FASTER_WHISPER_ID, "totalBytes": 80},
        }
        self.patches = [
            patch.object(engine, "inspect_model", side_effect=lambda path, *_: self.inspections[path]),
            patch.object(engine, "system_memory", return_value={"totalBytes": 16_000_000_000, "availableBytes": 12_000_000_000}),
            patch.object(engine.FasterWhisperAdapter, "load", autospec=True),
            patch.object(engine.TransformersAdapter, "load", autospec=True),
            patch.object(engine.PiperAdapter, "load", autospec=True),
        ]
        for item in self.patches:
            item.start()
        self.addCleanup(self._stop_patches)

    def _stop_patches(self):
        for item in reversed(self.patches):
            item.stop()

    def test_three_models_can_be_resident_and_unloaded_independently(self):
        for path in ("asr", "mt", "tts"):
            self.runtime.load(path)
        self.assertEqual({item["engine"] for item in self.runtime.loaded_models()}, {
            engine.FASTER_WHISPER_ID, engine.TRANSFORMERS_ID, engine.PIPER_ID,
        })
        with self.assertRaisesRegex(RuntimeError, "est déjà chargé"):
            self.runtime.load("asr-other")

        state = self.runtime.unload("C:/models/marian")
        self.assertEqual(state["unloadedEngines"], [engine.TRANSFORMERS_ID])
        self.assertEqual({item["engine"] for item in state["loadedModels"]}, {
            engine.FASTER_WHISPER_ID, engine.PIPER_ID,
        })

    def test_pipeline_runs_asr_then_translation_then_tts(self):
        for path in ("asr", "mt", "tts"):
            self.runtime.load(path)
        order = []
        with tempfile.NamedTemporaryFile(suffix=".wav") as audio, \
             patch.object(engine.FasterWhisperAdapter, "transcribe", autospec=True,
                          side_effect=lambda _self, *_args: (order.append("asr") or {"text": "Hello there", "segments": []})), \
             patch.object(engine.TransformersAdapter, "translate", autospec=True,
                          side_effect=lambda _self, _text: (order.append("translation") or {"translatedText": "Bonjour"})), \
             patch.object(engine.PiperAdapter, "synthesize", autospec=True,
                          side_effect=lambda _self, _text: (order.append("tts") or {"wavBase64": "AA==", "duration": 0.1})):
            audio.write(b"fake-wav-data")
            audio.flush()
            result = self.runtime.process_dubbing_file(audio.name, "en")
        self.assertEqual(order, ["asr", "translation", "tts"])
        self.assertEqual(result["translation"]["translatedText"], "Bonjour")
        self.assertEqual(result["speech"]["wavBase64"], "AA==")
        self.assertIn("total", result["timingsMs"])

    def test_pipeline_stops_after_empty_transcription(self):
        for path in ("asr", "mt", "tts"):
            self.runtime.load(path)
        with tempfile.NamedTemporaryFile(suffix=".wav") as audio, \
             patch.object(engine.FasterWhisperAdapter, "transcribe", return_value={"text": "", "segments": []}), \
             patch.object(engine.TransformersAdapter, "translate") as translate:
            audio.write(b"fake-wav-data")
            audio.flush()
            with self.assertRaisesRegex(RuntimeError, "Aucune parole reconnue"):
                self.runtime.process_dubbing_file(audio.name)
            translate.assert_not_called()


if __name__ == "__main__":
    unittest.main()
