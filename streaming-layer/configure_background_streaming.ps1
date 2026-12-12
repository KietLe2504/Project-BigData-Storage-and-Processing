param(
    [switch]$EnableApi,
    [switch]$DisableApi,
    [Nullable[int]]$MonthlyRequests,
    [Nullable[int]]$IntervalSeconds,
    [switch]$ResumeAfterError
)
$ErrorActionPreference = 'Stop'
if ($EnableApi -and $DisableApi) { throw 'Choose EnableApi or DisableApi.' }
$AeroState = Join-Path $PSScriptRoot 'state'
New-Item -ItemType Directory -Force $AeroState | Out-Null
$AeroConfig = Join-Path $AeroState 'automation_config.json'
$AeroValue = [ordered]@{ enabled=$false; interval_seconds=43200; monthly_request_limit=0; resume_token=0 }
if (Test-Path $AeroConfig) {
    $AeroExisting = Get-Content -Raw -Encoding UTF8 $AeroConfig | ConvertFrom-Json
    foreach ($AeroKey in @('enabled','interval_seconds','monthly_request_limit','resume_token')) {
        if ($null -ne $AeroExisting.PSObject.Properties[$AeroKey]) { $AeroValue[$AeroKey] = $AeroExisting.$AeroKey }
    }
}
if ($null -ne $MonthlyRequests) {
    if ($MonthlyRequests -lt 0 -or $MonthlyRequests -gt 1000000) { throw 'MonthlyRequests must be 0..1000000.' }
    $AeroValue.monthly_request_limit = [int]$MonthlyRequests
}
if ($null -ne $IntervalSeconds) {
    if ($IntervalSeconds -lt 60 -or $IntervalSeconds -gt 2678400) { throw 'IntervalSeconds must be 60..2678400.' }
    $AeroValue.interval_seconds = [int]$IntervalSeconds
}
if ($EnableApi) { $AeroValue.enabled = $true }
if ($DisableApi) { $AeroValue.enabled = $false }
if ($AeroValue.enabled -and $AeroValue.monthly_request_limit -lt 1) { throw 'Set a positive MonthlyRequests allocation based on available account quota.' }
if ($ResumeAfterError) { $AeroValue.resume_token = [int]$AeroValue.resume_token + 1 }
$AeroTemporary = $AeroConfig + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
[IO.File]::WriteAllText($AeroTemporary, ($AeroValue | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
if (Test-Path $AeroConfig) {
    $AeroBackup = $AeroConfig + '.' + [Guid]::NewGuid().ToString('N') + '.bak'
    [IO.File]::Replace($AeroTemporary, $AeroConfig, $AeroBackup)
    Remove-Item -LiteralPath $AeroBackup -Force
}
else { Move-Item -LiteralPath $AeroTemporary -Destination $AeroConfig }
Write-Host ('Background API enabled: ' + $AeroValue.enabled)
Write-Host ('Project limit per UTC month: ' + $AeroValue.monthly_request_limit + '; interval: ' + $AeroValue.interval_seconds + ' seconds.')
Write-Host 'The daemon reloads this file within about 10 seconds. This command does not reset its durable request ledger.'
