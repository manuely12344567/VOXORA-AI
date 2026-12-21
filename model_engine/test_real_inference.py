"""Opt-in smoke test against user-supplied real model/audio files.

Run with VOXORA_TEST_MODEL_DIR and VOXORA_TEST_AUDIO set after installing
requirements.txt and the model's independent audio decoding dependencies.
"""
import os
import unittest

from voxora_engine import ModelRuntime

MODEL_DIR = os.environ.get("VOXORA_TEST_MODEL_DIR")
AUDIO = os.environ.get("VOXORA_TEST_AUDIO")


@unittest.skipUnless(MODEL_DIR and AUDIO, "requires explicit real model and audio paths")
class RealFasterWhisperInferenceTest(unittest.TestCase):
    def test_load_transcribe_and_unload_are_real_and_usable(self):
        runtime = ModelRuntime()
        loaded = runtime.load(MODEL_DIR)
        self.assertEqual(loaded["status"], "loaded")
        self.assertIsNotNone(runtime.model)
        result = runtime.transcribe(AUDIO)
        self.assertEqual(result["status"], "usable")
        self.assertIn("text", result)
        runtime.unload()
        self.assertIsNone(runtime.model)
        self.assertIsNone(runtime.path)


if __name__ == "__main__":
    unittest.main()
