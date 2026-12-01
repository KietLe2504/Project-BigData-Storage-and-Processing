. (Join-Path $PSScriptRoot 'common.ps1')
Invoke-M5Compose -Arguments @('-f','compose.web.yml','stop','web','api')
Write-Host 'Da dung web/API; MongoDB, volumes va Streamlit khong bi dung.'
