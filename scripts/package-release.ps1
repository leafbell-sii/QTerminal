param(
    [string]$Version = "",
    [switch]$SkipBuild,
    [switch]$UseSkia
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    if ([string]::IsNullOrWhiteSpace($Version)) {
        $CargoToml = Get-Content (Join-Path $RepoRoot "Cargo.toml") -Raw
        if ($CargoToml -match '(?ms)\[workspace\.package\].*?version\s*=\s*"([^"]+)"') {
            $Version = $Matches[1]
        } else {
            throw "Failed to parse [workspace.package].version from Cargo.toml"
        }
    }

    if (-not $SkipBuild) {
        Write-Host "[1/3] Building Pure Rust + Slint release binaries (v$Version)..." -ForegroundColor Cyan
        if ($UseSkia) {
            cargo build --release --workspace --exclude qterminal-app
            if ($LASTEXITCODE -ne 0) { throw "cargo workspace build failed" }
            cargo build --release -p qterminal-app --no-default-features --features renderer-skia
            if ($LASTEXITCODE -ne 0) { throw "cargo qterminal-app (skia) build failed" }
        } else {
            cargo build --release --workspace
            if ($LASTEXITCODE -ne 0) { throw "cargo release build failed" }
        }
    }

    $OutDir = Join-Path (Join-Path $RepoRoot "dist-release") ("{0}v" -f $Version)
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

    $StageRoot = Join-Path $RepoRoot "target\package-stage"
    $PortableDir = Join-Path $StageRoot "QTerminal-$Version-windows-x64-portable"
    if (Test-Path $PortableDir) { Remove-Item -Recurse -Force $PortableDir }
    New-Item -ItemType Directory -Force -Path $PortableDir | Out-Null

    $Bins = @("qterminal.exe", "qterminal-pty-daemon.exe", "qterminal-elevated-helper.exe")
    foreach ($bin in $Bins) {
        $src = Join-Path $RepoRoot "target\release\$bin"
        if (-not $src -or -not (Test-Path $src)) { throw "Missing release binary: $src" }
        Copy-Item $src -Destination (Join-Path $PortableDir $bin) -Force
    }
    Set-Content -Path (Join-Path $PortableDir "portable.flag") -Value "portable" -NoNewline
    @"
QTerminal v$Version (Portable Edition - Windows x64)

Because 'portable.flag' is present alongside qterminal.exe, all settings,
presets, keybindings, file color rules, and session state are stored in
the local '.\data\' directory instead of %APPDATA%\QTerminal\.

To switch to standard AppData storage, remove 'portable.flag'.
"@ | Set-Content -Path (Join-Path $PortableDir "README-PORTABLE.txt") -Encoding UTF8

    $ZipPath = Join-Path $OutDir "QTerminal-$Version-windows-x64-portable.zip"
    if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
    Write-Host "[2/3] Creating Portable ZIP: $ZipPath" -ForegroundColor Cyan
    Compress-Archive -Path "$PortableDir\*" -DestinationPath $ZipPath -Force
    Remove-Item -Recurse -Force $PortableDir

    $MakensisPath = $null
    $MakensisCmd = Get-Command makensis -ErrorAction SilentlyContinue
    if ($MakensisCmd) {
        $MakensisPath = $MakensisCmd.Source
    } else {
        $Candidates = @(
            (Get-ChildItem "$env:LOCALAPPDATA\tauri\NSIS*\makensis.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -ExpandProperty FullName),
            "C:\Program Files (x86)\NSIS\makensis.exe",
            "C:\Program Files\NSIS\makensis.exe",
            "$env:USERPROFILE\scoop\apps\nsis\current\makensis.exe",
            "C:\ProgramData\chocolatey\bin\makensis.exe"
        ) | Where-Object { $_ -and (Test-Path $_) }
        if ($Candidates) {
            $MakensisPath = @($Candidates)[0]
        }
    }

    if ($MakensisPath) {
        $SetupPath = Join-Path $OutDir "QTerminal_${Version}_x64-setup.exe"
        if (Test-Path $SetupPath) { Remove-Item -Force $SetupPath }
        Write-Host "[3/3] Building NSIS installer ($MakensisPath)..." -ForegroundColor Cyan
        & $MakensisPath "/DVERSION=$Version" "/DOUTFILE=$SetupPath" (Join-Path $RepoRoot "packaging\nsis\installer.nsi")
        if ($LASTEXITCODE -ne 0) { throw "makensis failed (exit code $LASTEXITCODE)" }
    } else {
        Write-Host "[3/3] makensis not found in PATH or standard locations; skipped NSIS installer build (Portable ZIP created)." -ForegroundColor Yellow
    }

    Write-Host "Done! Artifacts in $OutDir" -ForegroundColor Green
    Get-ChildItem -Path $OutDir | ForEach-Object {
        Write-Host ("  {0} ({1} MB)" -f $_.FullName, [math]::Round($_.Length / 1MB, 2))
    }
} finally {
    Pop-Location
}
