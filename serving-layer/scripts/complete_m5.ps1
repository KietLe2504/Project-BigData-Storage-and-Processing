param([string]$SnapshotPath = '', [string]$SupplementPath = '')
$ErrorActionPreference = 'Stop'
$AeroRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
if (-not $SnapshotPath) {
    $AeroExports = Join-Path $AeroRoot 'batch-layer\spark_jobs\export\m2_to_m5'
    $AeroSnapshotFolder = Get-ChildItem $AeroExports -Directory |
        Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } |
        Sort-Object Name -Descending | Select-Object -First 1
    if ($null -eq $AeroSnapshotFolder) { throw 'No completed M2 snapshot. Finish ETL/EDA/export before M5.' }
    $SnapshotPath = $AeroSnapshotFolder.FullName
}
$SnapshotPath = (Resolve-Path -LiteralPath $SnapshotPath).Path
if (-not $SupplementPath) {
    $AeroBaseHash = (Get-FileHash (Join-Path $SnapshotPath 'kpi__year_route.jsonl') -Algorithm SHA256).Hash.ToLowerInvariant()
    $AeroSupplements = Join-Path $AeroRoot 'batch-layer\spark_jobs\export\m2_route_carriers'
    if (Test-Path $AeroSupplements) {
        foreach ($AeroFolder in (Get-ChildItem $AeroSupplements -Directory | Sort-Object Name -Descending)) {
            $AeroManifest = Join-Path $AeroFolder.FullName 'manifest.json'
            if (Test-Path $AeroManifest) {
                $AeroMeta = Get-Content $AeroManifest -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($AeroMeta.base_route_file_sha256 -eq $AeroBaseHash) { $SupplementPath = $AeroFolder.FullName; break }
            }
        }
    }
}
& (Join-Path $PSScriptRoot 'start_m5.ps1')
& (Join-Path $PSScriptRoot 'load_m2.ps1') -SnapshotPath $SnapshotPath -CheckOnly
& (Join-Path $PSScriptRoot 'load_m2.ps1') -SnapshotPath $SnapshotPath
& (Join-Path $PSScriptRoot 'verify_m5.ps1')
if ($SupplementPath) {
    & (Join-Path $PSScriptRoot 'load_route_carriers.ps1') -SupplementPath $SupplementPath -BaseSnapshotPath $SnapshotPath
} else {
    Write-Warning 'No matching route-carrier supplement: historical pages work, but route/airline details need script 10 export and load_route_carriers.ps1.'
}
Start-Process 'http://localhost:8501'
Write-Host 'Historical dashboard ready. For API stream, run start_m4.ps1 in another terminal, then verify_streaming.ps1.'
