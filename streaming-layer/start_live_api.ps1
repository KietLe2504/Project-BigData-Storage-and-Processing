param(
    [int]$IntervalSeconds = 60,
    [int]$MaxPolls = 15,
    [int]$MaxRequests = 15,
    [ValidateRange(1,100)][int]$MaxPages = 1,
    [ValidateRange(1,100)][int]$PageLimit = 25,
    [string]$DepartureIata = 'JFK',
    [string]$TargetPipeline = 'm4-flight-snapshots-1m-v1',
    [switch]$PlanOnly
)
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -eq 'Win32NT') {
    $env:PATH = @([Environment]::GetEnvironmentVariable('Path', 'Machine'),
                  [Environment]::GetEnvironmentVariable('Path', 'User'), $env:PATH) -join ';'
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
}
if ($IntervalSeconds -lt 60 -or $MaxPolls -lt 1 -or $MaxRequests -lt 1) {
    throw 'Interval >= 60 seconds, positive MaxPolls and MaxRequests are required.'
}
$AeroPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $AeroPython)) { throw 'Install streaming-layer Python .venv and requirements first.' }
$AeroProducer = Join-Path $PSScriptRoot 'producer.py'
$env:KAFKA_BOOTSTRAP_SERVERS = '127.0.0.1:29092'
$env:AVIATIONSTACK_DEP_IATA = $DepartureIata
$env:AVIATIONSTACK_LIMIT = [string]$PageLimit
$env:M3_TARGET_PIPELINE = $TargetPipeline
$AeroArguments = @('-u', $AeroProducer, '--mode', 'api', '--loop', '--publish-mode', 'snapshots',
    '--interval-seconds', [string]$IntervalSeconds, '--max-polls', [string]$MaxPolls,
    '--max-requests', [string]$MaxRequests, '--max-pages', [string]$MaxPages)
if ($PlanOnly) { $AeroArguments += '--plan' }
Write-Host ('Real API snapshots: ' + $DepartureIata + '; max requests this run=' + $MaxRequests + '; interval=' + $IntervalSeconds + 's')
Push-Location $PSScriptRoot
try {
    & $AeroPython @AeroArguments
    $AeroExitCode = $LASTEXITCODE
} finally { Pop-Location }
if ($AeroExitCode -ne 0) { throw ('Live producer failed (exit ' + $AeroExitCode + '). Review API/Kafka status; do not restart repeatedly if quota is exhausted.') }
