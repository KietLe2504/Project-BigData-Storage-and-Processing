. (Join-Path $PSScriptRoot 'common.ps1')
Invoke-M5Compose -Arguments @('-f','compose.web.yml','config','--quiet')
Invoke-M5Compose -Arguments @('-f','compose.web.yml','up','-d','--build','--wait','--wait-timeout','180','api','web') -LogName 'start_web.log'
$webPort = if ($env:M5_WEB_PORT) { $env:M5_WEB_PORT } else { '3000' }
$apiPort = if ($env:M5_API_PORT) { $env:M5_API_PORT } else { '8000' }
Write-Host "AERO React: http://localhost:$webPort"
Write-Host "OpenAPI: http://localhost:$apiPort/docs"
Write-Host 'Streamlit giu nguyen o cong cu. Script khong nap du lieu hay goi AviationStack.'
