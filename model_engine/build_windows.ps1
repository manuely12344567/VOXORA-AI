$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

function Invoke-CheckedProcess {
  param([string]$Executable, [string[]]$Arguments, [string]$Context)
  $output = & $Executable @Arguments 2>&1
  $exitCode = $LASTEXITCODE
  $output | ForEach-Object { Write-Host $_ }
  if ($exitCode -ne 0) {
    $detail = (($output | Select-Object -Last 12) -join ' ') -replace '%', '%25' -replace '\r', ' ' -replace '\n', ' '
    Write-Output "::error title=${Context}::exit $exitCode — $detail"
    throw "$Context (exit $exitCode)."
  }
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$engineRoot = Join-Path $repoRoot 'model_engine'
$tauriRoot = Join-Path $repoRoot 'apps/desktop/src-tauri'
$binaryDir = Join-Path $tauriRoot 'binaries'
$tempRoot = $env:RUNNER_TEMP
if (-not $tempRoot) { $tempRoot = $env:TEMP }
New-Item -ItemType Directory -Force -Path $binaryDir | Out-Null

Invoke-CheckedProcess 'python' @('--version') 'Python runtime check'
Invoke-CheckedProcess 'python' @('-m', 'pip', 'install', '--upgrade', 'pip') 'Upgrade pip'
Invoke-CheckedProcess 'python' @('-m', 'pip', 'install', '-r', (Join-Path $engineRoot 'requirements.txt')) 'Install Faster-Whisper build dependencies'
Invoke-CheckedProcess 'python' @(
  '-m', 'PyInstaller', '--clean', '--noconfirm', '--onefile',
  '--name', 'voxora-engine',
  '--distpath', $binaryDir,
  '--workpath', (Join-Path $tempRoot 'voxora-pyinstaller-work'),
  '--specpath', (Join-Path $tempRoot 'voxora-pyinstaller-spec'),
  '--collect-all', 'faster_whisper',
  '--collect-all', 'ctranslate2',
  '--collect-all', 'tokenizers',
  '--collect-all', 'av',
  (Join-Path $engineRoot 'voxora_engine.py')
) 'Bundle Faster-Whisper runtime with PyInstaller'

$engineExe = Join-Path $binaryDir 'voxora-engine.exe'
if (-not (Test-Path $engineExe)) { throw 'PyInstaller n’a pas produit voxora-engine.exe.' }
Invoke-CheckedProcess $engineExe @('--doctor') 'Bundled inference runtime smoke test'
