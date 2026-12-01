param(
    [ValidateSet('aviationstack', 'simulated')][string]$Source = 'aviationstack',
    [string]$Database = '',
    [string]$PipelineId = ''
)
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $Database) { $Database = if ($Source -eq 'simulated') { 'aero_m4_test' } else { 'aero_m5' } }
if (-not $PipelineId) { $PipelineId = if ($Source -eq 'simulated') { 'm4-flight-status-mock-v1' } else { 'm4-flight-status-v1' } }
$AeroRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$AeroCompose = Join-Path $AeroRoot 'serving-layer\compose.yml'
Invoke-M5Compose -Arguments @('run', '--rm', '-T', '--no-deps', '-e', ('M5_DATABASE=' + $Database), 'loader',
    'python', '-m', 'm5.stream_health', '--source', $Source, '--pipeline', $PipelineId, '--require-data',
    '--report', '/app/evidence/streaming_report.json', '--export', '/app/evidence/streaming_windows.jsonl') -LogName 'verify_streaming.log'
