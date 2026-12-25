# Build the embedded engine payload on Windows, into src-tauri/engine/bh-engine,
# where the Tauri bundler picks it up as a resource.
#
# This is the Windows counterpart of scripts/build-engine.sh: that script is bash and
# cannot run on a Windows build host, so a Windows installer was previously packaged
# with `-SkipEngine` against an older, Core-only payload. The result installed fine and
# silently had no scientific reviewer. Same contract as the shell script -- the payload
# carries bh-project, bioharness-host, bh-receptor and bh-mod, plus the default reviewer
# module Core loads by name.
#
# Sources are staged, never installed: PyInstaller gets them through `pathex` and the
# owner repos stay untouched (no *.egg-info written back).
#
# Usage:
#   scripts/package-windows.ps1 -EngineSrc C:\src-with\BioHarness+BioHarness-Projects `
#                               -EngineModules C:\src-with\BioHarness-Modules
#   # or call this script directly, with an already prepared build venv:
#   .\scripts\build-engine.ps1 -SourceRoot C:\build\engsrc `
#       -BuildVenv C:\build\eng-venv -DistRoot C:\build\engine-dist
#
# -SourceRoot must contain BioHarness/, BioHarness-Projects/, model-api/, integration/,
# receptor/ and bioharness-module-scientific-review/ (the last is staged from
# -ModulesPath when that is given).
[CmdletBinding()]
param(
    [string]$SourceRoot = $env:BH_ENGINE_SRCROOT,
    [string]$ModulesPath = $env:BH_ENGINE_MODULES,
    [string]$BuildVenv = $env:BH_BUILD_VENV,
    [string]$DistRoot = (Join-Path $env:TEMP 'bh-engine-dist'),
    [string]$WorkRoot = (Join-Path $env:TEMP 'bh-engine-work'),
    [switch]$DistOnly
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$out = Join-Path $repo 'src-tauri\engine\bh-engine'

function Fail($message) { Write-Error $message; exit 1 }

if (-not $SourceRoot -or -not (Test-Path (Join-Path $SourceRoot 'BioHarness')) -or
    -not (Test-Path (Join-Path $SourceRoot 'BioHarness-Projects'))) {
    Fail '-SourceRoot must contain BioHarness/ and BioHarness-Projects/ (or set BH_ENGINE_SRCROOT)'
}
if (-not $BuildVenv -or -not (Test-Path (Join-Path $BuildVenv 'Scripts\python.exe'))) {
    Fail '-BuildVenv must point at a venv with PyInstaller installed (or set BH_BUILD_VENV)'
}
$python = Join-Path $BuildVenv 'Scripts\python.exe'
$pyinstaller = Join-Path $BuildVenv 'Scripts\pyinstaller.exe'
if (-not (Test-Path $pyinstaller)) { Fail "$pyinstaller is missing; pip install pyinstaller into $BuildVenv" }

Write-Host '== 1/5 stage the reviewer module'
# Core loads the reviewer by the name in `[advisor] factory`, so PyInstaller cannot
# discover it from an import; it has to be staged or every local run stays UNREVIEWED.
$staged = Join-Path $SourceRoot 'bioharness-module-scientific-review'
if ($ModulesPath) {
    $candidate = Join-Path $ModulesPath 'packages\bioharness-module-scientific-review'
    if (-not (Test-Path $candidate)) { Fail "$candidate not found" }
    if (Test-Path $staged) { cmd /c rd /s /q "$staged" }
    robocopy $candidate $staged /E /XD __pycache__ .pytest_cache /XF *.pyc /NFL /NDL /NJH /NJS /NP | Out-Null
}
if (-not (Test-Path (Join-Path $staged 'src\bioharness_modules\scientific_review'))) {
    Fail "$staged lacks src\bioharness_modules\scientific_review; pass -ModulesPath or stage it yourself"
}

Write-Host '== 2/5 synthesise distribution metadata'
# The payload is not pip-installed, so `importlib.metadata.version()` would raise
# PackageNotFoundError inside the CLIs. Ship a minimal dist-info per staged package.
$meta = Join-Path ([System.IO.Path]::GetTempPath()) 'bh-engine-meta'
if (Test-Path $meta) { cmd /c rd /s /q "$meta" }
New-Item -ItemType Directory -Path $meta -Force | Out-Null
$metaCode = @'
import pathlib, sys, tomllib
staged, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
for pyproject in sorted(staged.glob('*/pyproject.toml')):
    data = tomllib.loads(pyproject.read_text(encoding='utf-8'))['project']
    name, version = data['name'], data['version']
    info = out / ('%s-%s.dist-info' % (name.replace('-', '_'), version))
    info.mkdir(parents=True, exist_ok=True)
    (info / 'METADATA').write_text(
        'Metadata-Version: 2.1\nName: %s\nVersion: %s\n' % (name, version), encoding='utf-8')
    print('  %s %s' % (name, version))
'@
& $python -c $metaCode $SourceRoot $meta
if ($LASTEXITCODE -ne 0) { Fail 'dist-info synthesis failed' }

Write-Host '== 3/5 import check'
$pathList = @(
    (Join-Path $SourceRoot 'BioHarness\src'),
    (Join-Path $SourceRoot 'BioHarness-Projects\src'),
    (Join-Path $SourceRoot 'model-api\src'),
    (Join-Path $SourceRoot 'integration\src'),
    (Join-Path $SourceRoot 'receptor\src'),
    (Join-Path $staged 'src')
) -join ';'
$env:PYTHONPATH = $pathList
& $python -c "import bioharness, bioharness_host, bioharness_projects, bioharness_receptor.cli, bioharness_integration.manager, bioharness_model_api, bioharness_modules.scientific_review; print('staged sources import ok')"
if ($LASTEXITCODE -ne 0) { Fail 'staged sources do not import' }
Remove-Item Env:PYTHONPATH

Write-Host '== 4/5 freeze to a single shared onedir payload'
$env:BH_BUILD_VENV = $BuildVenv
$env:BH_ENGINE_SRCROOT = $SourceRoot
if (Test-Path $DistRoot) { cmd /c rd /s /q "$DistRoot" }
if (Test-Path $WorkRoot) { cmd /c rd /s /q "$WorkRoot" }
$spec = Join-Path $repo 'scripts\engine\bh-engine.spec'
$log = Join-Path ([System.IO.Path]::GetTempPath()) 'bh-engine-pyinstaller.log'
& $pyinstaller --distpath $DistRoot --workpath $WorkRoot --clean --noconfirm $spec |
    Tee-Object -FilePath $log
if ($LASTEXITCODE -ne 0) { Fail "pyinstaller exited $LASTEXITCODE" }

Write-Host '== 5/5 stage into src-tauri/engine'
$built = Join-Path $DistRoot 'bh-engine'
$internal = Join-Path $built '_internal'
Get-ChildItem $meta -Directory | ForEach-Object {
    robocopy $_.FullName (Join-Path $internal $_.Name) /E /NFL /NDL /NJH /NJS /NP | Out-Null
}
# importlib.metadata discovery looks for *.dist-info in _internal, so every wheel's
# metadata has to come along, not just the staged packages'.
$site = Join-Path $BuildVenv 'Lib\site-packages'
Get-ChildItem $site -Directory -Filter '*.dist-info' | ForEach-Object {
    $target = Join-Path $internal $_.Name
    if (-not (Test-Path $target)) { robocopy $_.FullName $target /E /NFL /NDL /NJH /NJS /NP | Out-Null }
}

if (-not $DistOnly) {
    if (Test-Path $out) { cmd /c rd /s /q "$out" }
    New-Item -ItemType Directory -Path $out -Force | Out-Null
    robocopy $built $out /E /NFL /NDL /NJH /NJS /NP | Out-Null
}

# Fail closed: a payload that cannot answer --help without the build venv is not a
# payload, and shipping it would only fail on the user's machine.
$check = if ($DistOnly) { $built } else { $out }
foreach ($cli in 'bh-project', 'bioharness-host', 'bh-receptor', 'bh-mod') {
    & (Join-Path $check "$cli.exe") --help > $null 2>&1
    if ($LASTEXITCODE -ne 0) { Fail "$cli.exe --help failed in the payload" }
    Write-Host ("  {0,-16} ok" -f $cli)
}
$size = [math]::Round(((Get-ChildItem -LiteralPath $check -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "engine payload ready: $check ($size MB)"
