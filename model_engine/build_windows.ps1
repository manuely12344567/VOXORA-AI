$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$engineRoot = Join-Path $repoRoot 'model_engine'
$tauriRoot = Join-Path $repoRoot 'apps/desktop/src-tauri'
$binaryDir = Join-Path $tauriRoot 'binaries'
$tempRoot = $env:RUNNER_TEMP
if (-not $tempRoot) { $tempRoot = $env:TEMP }
New-Item -ItemType Directory -Force -Path $binaryDir | Out-Null

python --version
python -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw 'Impossible de mettre à jour pip.' }
python -m pip install -r (Join-Path $engineRoot 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Installation du runtime Faster-Whisper échouée.' }
python -m PyInstaller --clean --noconfirm --onefile `
  --name voxora-engine `
  --distpath $binaryDir `
  --workpath (Join-Path $tempRoot 'voxora-pyinstaller-work') `
  --specpath (Join-Path $tempRoot 'voxora-pyinstaller-spec') `
  --collect-all faster_whisper `
  --collect-all ctranslate2 `
  --collect-all tokenizers `
  --collect-all av `
  (Join-Path $engineRoot 'voxora_engine.py')
if ($LASTEXITCODE -ne 0) { throw 'PyInstaller n’a pas construit le moteur local.' }

$engineExe = Join-Path $binaryDir 'voxora-engine.exe'
if (-not (Test-Path $engineExe)) { throw 'PyInstaller n’a pas produit voxora-engine.exe.' }
& $engineExe --doctor
if ($LASTEXITCODE -ne 0) { throw 'Le runtime Faster-Whisper embarqué n’a pas passé son autodiagnostic.' }
