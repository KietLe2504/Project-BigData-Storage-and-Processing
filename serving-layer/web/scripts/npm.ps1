param([Parameter(ValueFromRemainingArguments=$true)][string[]]$NpmArgs)
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { throw 'Can Node.js >=22.12.0 trong PATH. Cai bang cach ban chon; script khong cai phan mem he thong.' }
Push-Location (Split-Path $PSScriptRoot -Parent)
try { & (Join-Path (Split-Path $npm.Source -Parent) 'node.exe') (Join-Path (Split-Path $npm.Source -Parent) 'node_modules\npm\bin\npm-cli.js') @NpmArgs; if ($LASTEXITCODE -ne 0) { throw "npm that bai: $LASTEXITCODE" } }
finally { Pop-Location }
