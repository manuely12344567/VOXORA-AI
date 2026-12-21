"""Opt-in inference smoke tests requiring user-supplied local models and audio/text."""
import base64
import os
import unittest

from voxora_engine import ModelRuntime

ASR_MODEL_DIR = os.environ.get("VOXORA_TEST_MODEL_DIR")
ASR_AUDIO = os.environ.get("VOXORA_TEST_AUDIO")
PIPER_MODEL_DIR = os.environ.get("VOXORA_TEST_PIPER_MODEL_DIR")
PIPER_TEXT = os.environ.get("VOXORA_TEST_PIPER_TEXT", "Bonjour, ceci est un test de synthèse vocale.")


@unittest.skipUnless(ASR_MODEL_DIR and ASR_AUDIO, "requires explicit real Faster-Whisper model and audio paths")
class RealFasterWhisperInferenceTest(unittest.TestCase):
    def test_load_transcribe_and_unload_are_real_and_usable(self):
        runtime = ModelRuntime()
        loaded = runtime.load(ASR_MODEL_DIR)
        self.assertEqual(loaded["status"], "loaded")
        self.assertIsNotNone(runtime.model)
        result = runtime.transcribe(ASR_AUDIO)
        self.assertEqual(result["status"], "usable")
        self.assertIn("text", result)
        runtime.unload()
        self.assertIsNone(runtime.model)
        self.assertIsNone(runtime.path)


@unittest.skipUnless(PIPER_MODEL_DIR, "requires VOXORA_TEST_PIPER_MODEL_DIR with a real ONNX voice and sidecar JSON")
class RealPiperSynthesisTest(unittest.TestCase):
    def test_load_generate_valid_wav_and_unload(self):
        runtime = ModelRuntime()
        loaded = runtime.load(PIPER_MODEL_DIR)
        self.assertEqual(loaded["status"], "loaded")
        result = runtime.synthesize(PIPER_TEXT)
        self.assertEqual(result["status"], "usable")
        self.assertGreater(result["sampleRate"], 0)
        self.assertGreater(result["duration"], 0)
        wav_bytes = base64.b64decode(result["wavBase64"])
        self.assertTrue(wav_bytes.startswith(b"RIFF"))
        runtime.unload()
        self.assertIsNone(runtime.model)
        self.assertIsNone(runtime.path)


if __name__ == "__main__":
    unittest.main()
