#!/usr/bin/env python3
"""Validate and package the Chromium MV3 extension for Microsoft Edge testing."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "prototype"
OUTPUT = ROOT / "dist" / "voxora-edge-extension.zip"
EXTENSION_FILES = (
    "manifest.json",
    "popup.html",
    "popup.css",
    "popup.js",
    "service-worker.js",
    "offscreen.html",
    "offscreen.js",
    "pcm-worklet.js",
)


def main() -> None:
    manifest = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("manifest_version") != 3:
        raise SystemExit("Edge package requires a Manifest V3 extension.")
    permissions = set(manifest.get("permissions", []))
    missing_permissions = {"tabCapture", "offscreen", "storage"} - permissions
    if missing_permissions:
        raise SystemExit(f"Manifest missing permissions: {', '.join(sorted(missing_permissions))}")

    entries = [(SOURCE / name, name) for name in EXTENSION_FILES]
    entries.append((ROOT / "README.md", "README.md"))
    missing_files = [str(path) for path, _ in entries if not path.is_file()]
    if missing_files:
        raise SystemExit("Extension files missing:\n" + "\n".join(missing_files))

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path, archive_name in entries:
            archive.write(path, archive_name)
    with zipfile.ZipFile(OUTPUT) as archive:
        if archive.testzip() is not None:
            raise SystemExit("Generated Edge extension archive failed ZIP integrity check.")
    print(f"Packaged {len(entries)} files: {OUTPUT}")


if __name__ == "__main__":
    main()
