<#
.SYNOPSIS
    Measures QTerminal Release binary NFR metrics (binary sizes, cold start window readiness,
    idle working set memory) and verifies portable mode data directory isolation.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\measure-nfr.ps1
#>
param(
    [string]$ReleaseDir = "target\release",
    [int]$WarmupSeconds = 4
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ExePath = Join-Path $RepoRoot (Join-Path $ReleaseDir "qterminal.exe")
$HelperPath = Join-Path $RepoRoot (Join-Path $ReleaseDir "qterminal-elevated-helper.exe")

if (-not (Test-Path $ExePath)) {
    throw "Release binary not found: $ExePath. Run scripts\package-release.ps1 first."
}

$exeSizeMB = [math]::Round((Get-Item $ExePath).Length / 1MB, 2)
$helperSizeMB = if (Test-Path $HelperPath) { [math]::Round((Get-Item $HelperPath).Length / 1MB, 2) } else { 0 }

Write-Host "=== QTerminal Release NFR Measurement ==="
Write-Host ("Main binary    : {0} ({1} MB)" -f $ExePath, $exeSizeMB)
Write-Host ("Elevated helper: {0} ({1} MB)" -f $HelperPath, $helperSizeMB)

# Launch in an isolated temporary portable directory so user %APPDATA% is untouched.
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("qterminal-nfr-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
try {
    Copy-Item $ExePath (Join-Path $tempRoot "qterminal.exe")
    if (Test-Path $HelperPath) {
        Copy-Item $HelperPath (Join-Path $tempRoot "qterminal-elevated-helper.exe")
    }
    New-Item -ItemType File -Path (Join-Path $tempRoot "portable.flag") -Force | Out-Null

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $proc = Start-Process -FilePath (Join-Path $tempRoot "qterminal.exe") -WorkingDirectory $tempRoot -PassThru

    $readyMs = $null
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while ([DateTime]::UtcNow -lt $deadline) {
        $proc.Refresh()
        if ($proc.HasExited) {
            break
        }
        if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {
            $readyMs = [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
            break
        }
        Start-Sleep -Milliseconds 25
    }

    if ($null -eq $readyMs) {
        Write-Warning "Main window handle did not appear within 15s (headless/sandboxed session?)."
    } else {
        Write-Host ("Cold start (MainWindowHandle ready): {0} ms (NFR target <= 1500 ms)" -f $readyMs)
    }

    Start-Sleep -Seconds $WarmupSeconds

    $proc.Refresh()
    if (-not $proc.HasExited) {
        $mainWsMB = [math]::Round($proc.WorkingSet64 / 1MB, 2)
        $mainPrivateMB = [math]::Round($proc.PrivateMemorySize64 / 1MB, 2)

        # Include child WebView2 processes spawned by this QTerminal instance (best-effort if CIM is restricted).
        $childWsBytes = 0
        $childCount = 0
        try {
            $childProcs = Get-CimInstance Win32_Process -Filter ("ParentProcessId = {0}" -f $proc.Id) -ErrorAction Stop
            foreach ($c in $childProcs) {
                $gp = Get-Process -Id $c.ProcessId -ErrorAction SilentlyContinue
                if ($gp) {
                    $childWsBytes += $gp.WorkingSet64
                    $childCount += 1
                }
            }
        } catch {
            Write-Host "Child WebView2 enumeration skipped (CIM/WMI unavailable in current session)."
        }
        $totalWsMB = [math]::Round(($proc.WorkingSet64 + $childWsBytes) / 1MB, 2)

        Write-Host ("Main process Working Set : {0} MB (Private: {1} MB)" -f $mainWsMB, $mainPrivateMB)
        Write-Host ("Child WebView2 processes : {0} (Combined WS: {1} MB, NFR idle target <= 150 MB)" -f $childCount, $totalWsMB)

        $portableDataExists = Test-Path (Join-Path $tempRoot "data")
        Write-Host ("Portable mode data/ dir  : {0}" -f $portableDataExists)

        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
}
finally {
    Start-Sleep -Milliseconds 300
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}
