<#
.SYNOPSIS
    Builds QTerminal Release binaries, bundles the elevated helper sidecar,
    creates the NSIS installer (.exe), and packages the portable (.zip) distribution.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1
    powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1 -Offline -SkipNsis
#>
param(
    [switch]$Offline,
    [switch]$SkipNsis
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$tauriConf = Get-Content (Join-Path $RepoRoot "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$version = $tauriConf.version
$sidecarDir = Join-Path $RepoRoot "src-tauri\binaries"
$sidecarTarget = Join-Path $sidecarDir "qterminal-elevated-helper-x86_64-pc-windows-msvc.exe"
$daemonSidecarTarget = Join-Path $sidecarDir "qterminal-pty-daemon-x86_64-pc-windows-msvc.exe"
$helperRelease = Join-Path $RepoRoot "target\release\qterminal-elevated-helper.exe"
$daemonRelease = Join-Path $RepoRoot "target\release\qterminal-pty-daemon.exe"
$mainRelease = Join-Path $RepoRoot "target\release\qterminal.exe"
$outDir = Join-Path (Join-Path $RepoRoot "dist-release") ("{0}v" -f $version)

# Step 1: Build elevated helper and persistent PTY daemon in release mode
Write-Host "=== [1/4] Building qterminal-elevated-helper & qterminal-pty-daemon (release) ==="
$cargoArgs = @("build", "--release", "-p", "qterminal-elevated-helper", "-p", "qterminal-pty-daemon")
if ($Offline) { $cargoArgs += "--offline" }
& cargo @cargoArgs
if ($LASTEXITCODE -ne 0) {
    throw "Failed to build sidecar binaries (exit code $LASTEXITCODE)"
}

# Step 2: Stage sidecar binaries for Tauri externalBin
Write-Host "=== [2/4] Staging sidecar binaries ==="
New-Item -ItemType Directory -Path $sidecarDir -Force | Out-Null
Copy-Item -Path $helperRelease -Destination $sidecarTarget -Force
Copy-Item -Path $daemonRelease -Destination $daemonSidecarTarget -Force
Write-Host ("Staged: {0} ({1} KB)" -f $sidecarTarget, [math]::Round((Get-Item $sidecarTarget).Length / 1KB, 1))
Write-Host ("Staged: {0} ({1} KB)" -f $daemonSidecarTarget, [math]::Round((Get-Item $daemonSidecarTarget).Length / 1KB, 1))

# Step 3: Build Tauri release (NSIS installer or --no-bundle)
Write-Host "=== [3/4] Building QTerminal Tauri release ==="
$tauriArgs = @("tauri", "build")
if ($SkipNsis) {
    $tauriArgs += "--no-bundle"
} else {
    $tauriArgs += @("--bundles", "nsis")
}
if ($Offline) {
    $tauriArgs += @("--", "--offline")
}
& pnpm @tauriArgs
if ($LASTEXITCODE -ne 0) {
    throw "Tauri release build failed (exit code $LASTEXITCODE)"
}

# Step 4: Package portable .zip distribution
Write-Host "=== [4/4] Creating portable ZIP package ==="
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$portableStage = Join-Path $outDir ("QTerminal-{0}-windows-x64-portable" -f $version)
$portableZip = Join-Path $outDir ("QTerminal-{0}-windows-x64-portable.zip" -f $version)

if (Test-Path $portableStage) { Remove-Item $portableStage -Recurse -Force }
if (Test-Path $portableZip) { Remove-Item $portableZip -Force }

New-Item -ItemType Directory -Path $portableStage -Force | Out-Null
Copy-Item -Path $mainRelease -Destination (Join-Path $portableStage "QTerminal.exe") -Force
Copy-Item -Path $helperRelease -Destination (Join-Path $portableStage "qterminal-elevated-helper.exe") -Force
Copy-Item -Path $daemonRelease -Destination (Join-Path $portableStage "qterminal-pty-daemon.exe") -Force
New-Item -ItemType File -Path (Join-Path $portableStage "portable.flag") -Force | Out-Null
@"
QTerminal v$version (Portable Edition - Windows x64)

Because 'portable.flag' is present alongside QTerminal.exe, all settings,
presets, keybindings, file color rules, and session state are stored in
the local '.\data\' directory instead of %APPDATA%\QTerminal\.

To switch to standard AppData storage, remove 'portable.flag'.
"@ | Set-Content -Path (Join-Path $portableStage "README-PORTABLE.txt") -Encoding UTF8

Compress-Archive -Path (Join-Path $portableStage "*") -DestinationPath $portableZip -Force
Remove-Item $portableStage -Recurse -Force

# Copy current version's NSIS installer to dist-release\<version>v if produced
$nsisDir = Join-Path $RepoRoot "target\release\bundle\nsis"
if (-not $SkipNsis -and (Test-Path $nsisDir)) {
    Get-ChildItem -Path $nsisDir -Filter ("*_{0}_*.exe" -f $version) | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination (Join-Path $outDir $_.Name) -Force
    }
}

Write-Host ""
Write-Host "=== Release Packaging Complete ==="
Get-ChildItem -Path $outDir | ForEach-Object {
    Write-Host ("  {0} ({1} MB)" -f $_.FullName, [math]::Round($_.Length / 1MB, 2))
}
