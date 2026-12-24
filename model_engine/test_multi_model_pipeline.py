"""Checks simultaneous residency and ordered CPU execution for the three model roles."""
import base64
import io
import tempfile
import wave
from pathlib import Path
import unittest
from unittest.mock import patch

import voxora_engine as engine


def fake_speech(text):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(22050)
        wav_file.writeframes(bytes(440))
    return {"wavBase64": base64.b64encode(buffer.getvalue()).decode("ascii"), "text": text,
            "duration": 0.01, "sampleRate": 22050, "channels": 1}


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

    def test_transcript_chunking_keeps_complete_sentences_together_when_possible(self):
        text = "First sentence. Second sentence. Third?"
        transcription = {"text": text, "segments": [
            {"text": "First sentence. Second "},
            {"text": "sentence. Third?"},
        ]}

        chunks = engine.chunk_transcript_text(transcription, max_chars=34)

        self.assertEqual(chunks, ["First sentence. Second sentence.", "Third?"])
        self.assertEqual(" ".join(chunks), text)
        self.assertTrue(all(len(chunk) <= 34 for chunk in chunks))

    def test_oversized_sentence_fallback_preserves_words_and_following_sentence(self):
        long_sentence = "This " + "word " * 80 + "ends."
        text = long_sentence + " Next sentence."

        chunks = engine.chunk_transcript_text({"text": text}, max_chars=50)

        self.assertTrue(all(len(chunk) <= 50 for chunk in chunks))
        self.assertEqual(" ".join(chunks).split(), text.split())
        self.assertEqual(chunks[-1], "Next sentence.")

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
                          side_effect=lambda _self, text: (order.append("tts") or fake_speech(text))):
            audio.write(b"fake-wav-data")
            audio.flush()
            result = self.runtime.process_dubbing_file(audio.name, "en")
        self.assertEqual(order, ["asr", "translation", "tts"])
        self.assertEqual(result["translation"]["translatedText"], "Bonjour")
        self.assertTrue(result["speech"]["wavBase64"].startswith("UklGR"))
        self.assertEqual(result["timingsMs"]["chunkCount"], 1)
        self.assertIn("total", result["timingsMs"])

    def test_long_transcript_is_split_and_each_chunk_runs_mt_then_tts_in_order(self):
        for path in ("asr", "mt", "tts"):
            self.runtime.load(path)
        order = []
        mt_inputs = []
        segments = [{"text": f"Phrase {index}. " + ("mot " * 60)} for index in range(8)]
        transcription = {"text": " ".join(segment["text"] for segment in segments), "segments": segments}
        with tempfile.NamedTemporaryFile(suffix=".wav") as audio, \
             patch.object(engine.FasterWhisperAdapter, "transcribe", autospec=True,
                          side_effect=lambda _self, *_args: (order.append("asr") or transcription)), \
             patch.object(engine.TransformersAdapter, "translate", autospec=True,
                          side_effect=lambda _self, text: (order.append("mt") or mt_inputs.append(text) or {"translatedText": f"FR: {text}"})), \
             patch.object(engine.PiperAdapter, "synthesize", autospec=True,
                          side_effect=lambda _self, text: (order.append("tts") or fake_speech(text))):
            audio.write(b"fake-wav-data")
            audio.flush()
            result = self.runtime.process_dubbing_file(audio.name, "en")

        self.assertGreater(len(transcription["text"]), 1000)
        self.assertGreater(len(mt_inputs), 1)
        self.assertTrue(all(len(chunk) <= engine.PIPELINE_CHUNK_CHARS for chunk in mt_inputs))
        self.assertEqual(order, ["asr", *[stage for _ in mt_inputs for stage in ("mt", "tts")]])
        self.assertEqual(result["timingsMs"]["chunkCount"], len(mt_inputs))
        self.assertGreater(len(result["translation"]["translatedText"]), 1000)
        combined = base64.b64decode(result["speech"]["wavBase64"])
        with wave.open(io.BytesIO(combined), "rb") as wav_file:
            self.assertEqual(wav_file.getnchannels(), 1)
            self.assertGreater(wav_file.getnframes(), 220)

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
