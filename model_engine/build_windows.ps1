$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$engineRoot = Join-Path $repoRoot 'model_engine'
$tauriRoot = Join-Path $repoRoot 'apps/desktop/src-tauri'
$binaryDir = Join-Path $tauriRoot 'binaries'
New-Item -ItemType Directory -Force -Path $binaryDir | Out-Null

python -m pip install --upgrade pip
python -m pip install -r (Join-Path $engineRoot 'requirements.txt')
python -m PyInstaller --clean --noconfirm --onefile `
  --name voxora-engine `
  --distpath $binaryDir `
  --workpath (Join-Path $env:RUNNER_TEMP 'voxora-pyinstaller-work') `
  --specpath (Join-Path $env:RUNNER_TEMP 'voxora-pyinstaller-spec') `
  --collect-all faster_whisper `
  --collect-all ctranslate2 `
  --collect-all tokenizers `
  --collect-all av `
  (Join-Path $engineRoot 'voxora_engine.py')

$engineExe = Join-Path $binaryDir 'voxora-engine.exe'
if (-not (Test-Path $engineExe)) { throw 'PyInstaller n’a pas produit voxora-engine.exe.' }
& $engineExe --doctor
if ($LASTEXITCODE -ne 0) { throw 'Le runtime Faster-Whisper embarqué n’a pas passé son autodiagnostic.' }
