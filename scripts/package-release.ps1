param(
    [string]$Version = "0.3.0-dev",
    [switch]$SkipBuild,
    [switch]$UseSkia
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    if (-not $SkipBuild) {
        Write-Host "[1/3] Building Pure Rust + Slint release binaries..." -ForegroundColor Cyan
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

    $DistDir = Join-Path $RepoRoot "dist"
    $PortableDir = Join-Path $DistDir "QTerminal-$Version-portable-x64"
    if (Test-Path $PortableDir) { Remove-Item -Recurse -Force $PortableDir }
    New-Item -ItemType Directory -Force -Path $PortableDir | Out-Null

    $Bins = @("qterminal.exe", "qterminal-pty-daemon.exe", "qterminal-elevated-helper.exe")
    foreach ($bin in $Bins) {
        $src = Join-Path $RepoRoot "target\release\$bin"
        if (-not (Test-Path $src)) { throw "Missing release binary: $src" }
        Copy-Item $src -Destination (Join-Path $PortableDir $bin)
    }
    Set-Content -Path (Join-Path $PortableDir "portable.flag") -Value "portable" -NoNewline

    $ZipPath = Join-Path $DistDir "QTerminal-$Version-portable-x64.zip"
    if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
    Write-Host "[2/3] Creating Portable ZIP: $ZipPath" -ForegroundColor Cyan
    Compress-Archive -Path "$PortableDir\*" -DestinationPath $ZipPath

    $Makensis = Get-Command makensis -ErrorAction SilentlyContinue
    if ($Makensis) {
        Write-Host "[3/3] Building NSIS installer..." -ForegroundColor Cyan
        & $Makensis.Source "/DVERSION=$Version" (Join-Path $RepoRoot "packaging\nsis\installer.nsi")
        if ($LASTEXITCODE -ne 0) { throw "makensis failed" }
    } else {
        Write-Host "[3/3] makensis not found in PATH; skipped NSIS installer build (Portable ZIP created)." -ForegroundColor Yellow
    }

    Write-Host "Done! Artifacts in $DistDir" -ForegroundColor Green
} finally {
    Pop-Location
}
