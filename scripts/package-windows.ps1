#!/usr/bin/env pwsh
# Build the shippable Windows artifact in one documented place, mirroring
# scripts/package-macos.sh so the two platforms are not produced by tribal
# knowledge. The app is only as new as the payload it carries, so the payload is
# staged and verified before the shell is built, and the bundled copy is checked
# against the staged one afterwards.
#
# The payload itself is produced by PyInstaller with the CPU-only torch build
# (see src-tauri/engine and scripts/engine/bh-engine.spec). That step needs
# BH_BUILD_VENV and a full source tree; on a Windows box that only has to
# re-package, pass -EngineDist to reuse an already-built dist directory.
#
# Usage (PowerShell 7):
#   ./scripts/package-windows.ps1 -SkipEngine            # reuse the staged payload
#   ./scripts/package-windows.ps1 -OfflineWebView       # also embed WebView2 (~+300 MB)
#   ./scripts/package-windows.ps1 -DistOnly             # stage+verify payload only
#
# Exit codes: 0 packaged, 1 a gate refused, 2 usage/environment error.
[CmdletBinding()]
param(
    [string]$EngineDist = "",
    [switch]$SkipEngine,
    [switch]$DistOnly,
    # Ship the ~300 MB WebView2 standalone installer inside the NSIS so a machine
    # with no runtime and no network can still install. Off by default: it
    # triples the download for everyone who can reach Microsoft.
    [switch]$OfflineWebView,
    # Opt back into the tiny online bootstrapper: smallest download, but a machine
    # with no WebView2 and no route to Microsoft installs to a blank window.
    [switch]$OnlineBootstrapper
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

$engine = Join-Path $repo "src-tauri/engine/bh-engine"
$clis = @("bh-project", "bioharness-host", "bh-receptor", "bh-mod")

function Fail([string]$message) {
    Write-Host "refused: $message" -ForegroundColor Red
    exit 1
}

# Fail closed on a payload that cannot answer for itself: an older frozen
# receptor silently rejects profiles it predates (issue #9 shipped exactly that).
function Assert-Payload([string]$dir) {
    foreach ($cli in $clis) {
        $exe = Join-Path $dir "$cli.exe"
        if (-not (Test-Path $exe)) { Fail "payload is missing $cli.exe" }
        $null = & $exe --help 2>&1
        if ($LASTEXITCODE -ne 0) { Fail "$cli.exe --help exited $LASTEXITCODE" }
    }
    Write-Host "   payload answers --help for all four CLIs"
}

# One digest for the whole tree: path + content hash, sorted. A same-sized but
# older payload is the failure these gates exist for (issue #9).
function Get-TreeDigest([string]$dir) {
    $lines = Get-ChildItem -LiteralPath $dir -Recurse -File |
        Sort-Object FullName |
        ForEach-Object { "{0}  {1}" -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.FullName.Substring($dir.Length + 1) }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))
    return [pscustomobject]@{
        Digest = ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace "-", "").ToLower()
        Lines  = $lines
    }
}

$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
# tauri reads CI as a boolean flag; "1" is rejected outright, "true" is not.
if ($env:CI) { $env:CI = "true" }

if ($EngineDist) {
    Write-Host "== 1/3 stage payload from $EngineDist"
    if (-not (Test-Path $EngineDist)) { Fail "EngineDist not found: $EngineDist" }
    if (Test-Path $engine) { cmd /c rd /s /q "`"$engine`"" }
    New-Item -ItemType Directory -Path $engine -Force | Out-Null
    Copy-Item -Path (Join-Path $EngineDist "*") -Destination $engine -Recurse -Force
    # tar/zip transfers from macOS carry AppleDouble resource forks that Tauri
    # tries to parse as JSON capabilities and dies on with a UTF-8 error.
    Get-ChildItem -LiteralPath $engine -Recurse -Force -File | Where-Object { $_.Name -like '._*' -or $_.Name -eq '.DS_Store' } | Remove-Item -Force
} elseif ($SkipEngine) {
    Write-Host "== 1/3 stage payload (reused: -SkipEngine)"
} else {
    Write-Host "== 1/3 build payload"
    Fail "payload build needs BH_BUILD_VENV plus source trees; pass -EngineDist <dir> or -SkipEngine"
}

if (-not (Test-Path $engine)) { Fail "no payload at src-tauri/engine/bh-engine" }
Assert-Payload $engine

if ($DistOnly) {
    Write-Host "== 2/3 shell (skipped: -DistOnly)"
    Write-Host "== 3/3 installer (skipped: -DistOnly)"
    exit 0
}

Write-Host "== 2/3 shell + NSIS installer"
$before = Get-TreeDigest $engine
# Config override instead of editing tauri.conf.json: the variant is a property of
# this one build. The default follows tauri.conf.json (embedBootstrapper), because
# the download bootstrapper leaves an intranet-offline machine at a blank window.
$webviewMode = if ($OfflineWebView) { "offlineInstaller" } elseif ($OnlineBootstrapper) { "downloadBootstrapper" } else { "embedBootstrapper" }
Write-Host "   webviewInstallMode $webviewMode"
# Hand the override to tauri as a file, not as an inline JSON argument: Windows
# PowerShell 5.1 strips the inner double quotes of a native argument, so
# --config '{"bundle":...}' reaches the CLI as {bundle:...} and dies on "key must
# be a string". tauri accepts a config file path just as well.
$overridePath = Join-Path ([System.IO.Path]::GetTempPath()) "bh-tauri-override.json"
$overrideJson = '{"bundle":{"windows":{"webviewInstallMode":{"type":"' + $webviewMode + '"}}}}'
Set-Content -LiteralPath $overridePath -Value $overrideJson -Encoding ascii
Write-Host "   override -> $overridePath ($overrideJson)"
pnpm tauri build --bundles nsis --config $overridePath
if ($LASTEXITCODE -ne 0) { Fail "tauri build exited $LASTEXITCODE" }

$bundled = Join-Path $repo "target/release/bundle/nsis"
$installer = Get-ChildItem -LiteralPath $bundled -Filter "*-setup.exe" |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $installer) { Fail "no *-setup.exe under $bundled" }

Write-Host "== 3/3 record which payload this installer carries"
# NSIS embeds the resource tree in a compressed exe, so it cannot be read back
# out cheaply. Instead, hash the staged tree before and after the build (a build
# that mutates or consumes the payload is refused) and ship a manifest next to
# the installer so the artifact stays traceable to one exact payload.
$after = Get-TreeDigest $engine
if ($before.Digest -ne $after.Digest) {
    Fail "the build changed src-tauri/engine/bh-engine ($($before.Digest.Substring(0,12)) -> $($after.Digest.Substring(0,12)))"
}
$manifest = Join-Path $bundled "payload-manifest.sha256"
$after.Lines | Set-Content -LiteralPath $manifest -Encoding utf8
Write-Host "   payload digest $($after.Digest.Substring(0,16)) ($($after.Lines.Count) files) -> $manifest"

if ($OfflineWebView) {
    $renamed = Join-Path $bundled ($installer.BaseName -replace '-setup$', '-setup-offline-webview2.exe')
    Move-Item -LiteralPath $installer.FullName -Destination $renamed -Force
    $installer = Get-Item -LiteralPath $renamed
}

$size = $installer.Length
$sha = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
Write-Host ""
Write-Host $installer.FullName
Write-Host ("  {0} bytes ({1:N2} MiB)" -f $size, ($size / 1MB))
Write-Host "  sha256 $sha"
