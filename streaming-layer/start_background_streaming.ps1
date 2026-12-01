param(
    [switch]$EnableApi,
    [Nullable[int]]$MonthlyRequests,
    [Nullable[int]]$IntervalSeconds,
    [string]$BatchNetwork = '',
    [string]$Database = 'aero_m5'
)
$ErrorActionPreference = 'Stop'
$AeroRoot = Split-Path $PSScriptRoot -Parent
. (Join-Path $AeroRoot 'serving-layer\scripts\common.ps1')
function Invoke-AutoDocker {
    param([string[]]$Arguments)
    $AeroPrevious = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $script:M5Docker @Arguments
        if ($LASTEXITCODE -ne 0) { throw ('Docker failed: ' + ($Arguments -join ' ')) }
    } finally { $ErrorActionPreference = $AeroPrevious }
}
if ($Database -notmatch '^[A-Za-z0-9_-]{1,50}$') { throw 'Invalid database name.' }
$env:M5_DATABASE = $Database
if ($EnableApi -and ($null -eq $MonthlyRequests -or $MonthlyRequests -lt 1)) {
    throw 'EnableApi requires an explicit positive MonthlyRequests allocation.'
}
if ($null -ne $IntervalSeconds -and ($IntervalSeconds -lt 60 -or $IntervalSeconds -gt 2678400)) { throw 'Invalid IntervalSeconds.' }
$AeroConfig = Join-Path $PSScriptRoot 'state\automation_config.json'
if (-not (Test-Path $AeroConfig)) {
    New-Item -ItemType Directory -Force (Split-Path $AeroConfig -Parent) | Out-Null
    Copy-Item (Join-Path $PSScriptRoot 'automation_config.example.json') $AeroConfig
}
$AeroSecret = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path $AeroSecret)) { Copy-Item (Join-Path $PSScriptRoot '.env.example') $AeroSecret }
$AeroBatch = Join-Path $AeroRoot 'batch-layer\docker-compose.yml'
$AeroServing = Join-Path $AeroRoot 'serving-layer\compose.yml'
$AeroWeb = Join-Path $AeroRoot 'serving-layer\compose.web.yml'
$AeroKafka = Join-Path $PSScriptRoot 'compose.yml'
$AeroBackground = Join-Path $PSScriptRoot 'compose.background.yml'
Invoke-AutoDocker -Arguments @('info','--format','{{.ServerVersion}}')
Invoke-AutoDocker -Arguments @('compose','-f',$AeroBatch,'up','-d','namenode','datanode')
$AeroNameInfo = Invoke-AutoDocker -Arguments @('inspect','aero-namenode') | ConvertFrom-Json
if (-not $BatchNetwork) {
    $AeroNetworks = @($AeroNameInfo[0].NetworkSettings.Networks.PSObject.Properties.Name)
    if ($AeroNetworks.Count -ne 1) { throw 'Specify BatchNetwork when NameNode uses multiple networks.' }
    $BatchNetwork = $AeroNetworks[0]
}
$env:AERO_BATCH_NETWORK = $BatchNetwork
Invoke-AutoDocker -Arguments @('compose','-f',$AeroServing,'-f',$AeroWeb,'up','-d','--build','--wait','--wait-timeout','180','mongo','api','web')
$AeroMongoId = Invoke-AutoDocker -Arguments @('compose','-f',$AeroServing,'ps','-q','mongo')
$AeroMongo = Invoke-AutoDocker -Arguments @('inspect',$AeroMongoId) | ConvertFrom-Json
if (@($AeroMongo[0].NetworkSettings.Networks.PSObject.Properties.Name) -notcontains $BatchNetwork) {
    Invoke-AutoDocker -Arguments @('network','connect','--alias','mongo',$BatchNetwork,$AeroMongoId)
}
# Existing manual queries must release their checkpoint before the background writer starts.
$AeroRunningNames = @(Invoke-AutoDocker -Arguments @('ps','--format','{{.Names}}'))
if ($AeroRunningNames -contains 'aero-spark') {
    $AeroHealth = Invoke-AutoDocker -Arguments @('exec','-u','root','-e','PYTHONPATH=/opt/serving-layer',
        '-e','M5_MONGO_URI=mongodb://mongo:27017','-e',('M5_DATABASE=' + $Database),'aero-spark',
        'python3','-m','m5.stream_health','--source','aviationstack','--pipeline','m4-flight-snapshots-1m-v1','--processes') | ConvertFrom-Json
    if (@($AeroHealth.m4_processes).Count -gt 0) { throw 'A manual M4 query is running. Stop that query first; keep its checkpoint.' }
}
$AeroStatus = Join-Path $PSScriptRoot 'state\producer_status.json'
if (Test-Path $AeroStatus) {
    $AeroPreviousStatus = Get-Content -Raw -Encoding UTF8 $AeroStatus | ConvertFrom-Json
    if ($AeroPreviousStatus.runtime_mode -ne 'daemon' -and $AeroPreviousStatus.state -in @('starting','polling','waiting')) {
        $AeroDeadline = if ($AeroPreviousStatus.next_poll_at) { [DateTimeOffset]::Parse($AeroPreviousStatus.next_poll_at) } else { [DateTimeOffset]::Parse($AeroPreviousStatus.updated_at) }
        if ($AeroDeadline.AddSeconds(90) -gt [DateTimeOffset]::UtcNow) { throw 'A recent manual producer exists. Stop it before enabling the background producer.' }
    }
}
Invoke-AutoDocker -Arguments @('compose','-f',$AeroKafka,'-f',$AeroBackground,'config','--quiet')
Invoke-AutoDocker -Arguments @('compose','-f',$AeroKafka,'-f',$AeroBackground,'up','-d','--build','--wait','--wait-timeout','300','kafka','m4-worker','producer')
if ($EnableApi -or $null -ne $MonthlyRequests -or $null -ne $IntervalSeconds) {
    $AeroSettings = @{}
    if ($EnableApi) { $AeroSettings.EnableApi = $true }
    if ($null -ne $MonthlyRequests) { $AeroSettings.MonthlyRequests = $MonthlyRequests }
    if ($null -ne $IntervalSeconds) { $AeroSettings.IntervalSeconds = $IntervalSeconds }
    & (Join-Path $PSScriptRoot 'configure_background_streaming.ps1') @AeroSettings
}
Write-Host 'M3/M4 are running in Docker. Terminals may be closed.'
Write-Host 'Dashboard: http://localhost:3000/streaming'
Write-Host 'Enable Docker Desktop startup at sign-in for operation after Windows restarts. The computer must remain awake.'
