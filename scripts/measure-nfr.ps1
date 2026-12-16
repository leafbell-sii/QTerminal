param(
    [string]$ExePath = "target\release\qterminal.exe",
    [int]$WarmupSeconds = 5
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$FullExe = Join-Path $RepoRoot $ExePath

if (-not (Test-Path $FullExe)) {
    throw "Release binary not found at $FullExe. Run 'cargo build --release --workspace' first."
}

$SizeMb = [math]::Round((Get-Item $FullExe).Length / 1MB, 2)
Write-Host "Binary: $FullExe ($SizeMb MB)" -ForegroundColor Cyan

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$proc = Start-Process -FilePath $FullExe -PassThru
try {
    while (-not $proc.HasExited -and $proc.MainWindowHandle -eq 0 -and $sw.ElapsedMilliseconds -lt 10000) {
        Start-Sleep -Milliseconds 25
        $proc.Refresh()
    }
    $sw.Stop()
    Write-Host "Cold startup to window handle: $($sw.ElapsedMilliseconds) ms" -ForegroundColor Green

    Start-Sleep -Seconds $WarmupSeconds
    $proc.Refresh()
    $rssMb = [math]::Round($proc.WorkingSet64 / 1MB, 2)
    Write-Host "Idle WorkingSet (RSS) after ${WarmupSeconds}s: $rssMb MB" -ForegroundColor Green
} finally {
    if (-not $proc.HasExited) {
        $proc.CloseMainWindow() | Out-Null
        Start-Sleep -Milliseconds 500
        if (-not $proc.HasExited) { $proc.Kill() }
    }
}
