from pathlib import Path
import tempfile
import unittest

from model_registry import ModelFamilyAdapter, ModelRegistry


class ToyAdapter(ModelFamilyAdapter):
    engine = "toy-local"
    architecture = "toy-v1"
    category = "Other"
    dependencies = ()

    def detect(self, files, root):
        return "model.toy" in files

    def validate(self, files, root):
        return {"requiredFiles": ["model.toy"], "optionalFiles": [], "missingFiles": [],
                "modelFile": "model.toy", "configFile": "model.toy", "errors": [], "warnings": []}


class RegistryExtensionTests(unittest.TestCase):
    def test_new_family_registers_without_changing_generic_scanner(self):
        registry = ModelRegistry()
        registry.register(ToyAdapter())
        with tempfile.TemporaryDirectory() as directory:
            model = Path(directory) / "model.toy"
            model.write_bytes(b"fixture")
            result = registry.inspect(directory)
        self.assertEqual(result["architecture"], "toy-v1")
        self.assertEqual(result["engine"], "toy-local")
        self.assertEqual(result["category"], "Other")
        self.assertEqual(result["manifest"]["requiredFiles"], ["model.toy"])

    def test_duplicate_engine_registration_is_rejected(self):
        registry = ModelRegistry()
        registry.register(ToyAdapter())
        with self.assertRaisesRegex(ValueError, "déjà enregistré"):
            registry.register(ToyAdapter())


if __name__ == "__main__":
    unittest.main()
