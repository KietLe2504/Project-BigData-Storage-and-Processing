$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'configure_background_streaming.ps1') -DisableApi
$AeroRoot = Split-Path $PSScriptRoot -Parent
. (Join-Path $AeroRoot 'serving-layer\scripts\common.ps1')
& $script:M5Docker compose -f (Join-Path $PSScriptRoot 'compose.yml') -f (Join-Path $PSScriptRoot 'compose.background.yml') stop producer m4-worker
if ($LASTEXITCODE -ne 0) { throw 'Could not stop background services; inspect Docker Desktop.' }
Write-Host 'M3/M4 stopped. Kafka, HDFS, MongoDB, checkpoints and the request ledger are preserved.'
