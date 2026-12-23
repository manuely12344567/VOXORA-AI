"""Subprocess-level checks for the worker's diagnostic stream."""
import json
import os
import subprocess
import sys
from pathlib import Path
import unittest


class WorkerDiagnosticTests(unittest.TestCase):
    def test_worker_returns_error_and_writes_traceback_to_stderr(self):
        worker = Path(__file__).with_name("voxora_engine.py")
        request = json.dumps({"command": "diagnostic-test-unknown"}) + "\n"
        completed = subprocess.run(
            [sys.executable, str(worker), "--worker"],
            input=request,
            text=True,
            capture_output=True,
            timeout=15,
            check=False,
        )
        self.assertEqual(completed.returncode, 0)
        response = json.loads(completed.stdout.splitlines()[0])
        self.assertFalse(response["ok"])
        self.assertIn("Commande inconnue", response["error"])
        self.assertIn("Traceback", completed.stderr)

    def test_worker_forces_utf8_for_protocol_even_if_windows_codepage_is_cp1252(self):
        worker = Path(__file__).with_name("voxora_engine.py")
        request = json.dumps({"command": "commande-inconnue-é"}, ensure_ascii=False).encode("utf-8") + b"\n"
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "cp1252"
        completed = subprocess.run(
            [sys.executable, str(worker), "--worker"],
            input=request,
            capture_output=True,
            timeout=15,
            check=False,
            env=env,
        )
        self.assertEqual(completed.returncode, 0)
        response = json.loads(completed.stdout.decode("utf-8").splitlines()[0])
        self.assertFalse(response["ok"])
        self.assertIn("commande-inconnue-é", response["error"])
        completed.stderr.decode("utf-8")


if __name__ == "__main__":
    unittest.main()
