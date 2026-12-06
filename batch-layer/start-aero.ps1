# start-aero.ps1 - bat cum k3d "aero" va cho dashboard san sang.
# Chay: Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force; .\start-aero.ps1
# Luu y: KHONG chay "k3d cluster create" lai (se mat cum). Script nay chi start lai.

$ErrorActionPreference = "Continue"
$ns = "aero"
$timeoutSec = 600

function Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }

# 1) Docker
Step "1/5 Kiem tra Docker"
$v = docker info --format "{{.ServerVersion}}" 2>$null
if (-not $v) {
  Write-Host "Docker chua san sang. Mo Docker Desktop, cho bieu tuong 'running' roi chay lai." -ForegroundColor Red
  exit 1
}
Write-Host "Docker $v"

# 2) Cum + registry
Step "2/5 Bat cum k3d va registry"
k3d cluster start aero
docker start k3d-aero-registry.localhost 2>$null | Out-Null
k3d cluster list

# 3) kubectl
Step "3/5 Kiem tra kubectl"
kubectl get nodes 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "kubectl loi ket noi, nap lai kubeconfig..." -ForegroundColor Yellow
  k3d kubeconfig merge aero --kubeconfig-merge-default --kubeconfig-switch-context | Out-Null
}
kubectl get nodes
if ($LASTEXITCODE -ne 0) {
  Write-Host "Van loi kubectl. Gui output lenh 'kubectl get nodes' de kiem tra." -ForegroundColor Red
  exit 1
}

# 4) Cho pod
Step "4/5 Cho 6 pod (namenode, datanode, kafka, mongo, m4-streaming, dashboard)"
$names = "namenode-0","datanode-0","kafka-0","mongo-0","m4-streaming","dashboard"
$deadline = (Get-Date).AddSeconds($timeoutSec)
while ($true) {
  $pods = kubectl -n $ns get pods --no-headers 2>$null
  $ready = 0
  foreach ($n in $names) {
    $line = $pods | Where-Object { $_ -match "^$n" -and $_ -notmatch "Completed" } | Select-Object -First 1
    if ($line -and $line -match "\s1/1\s+Running") { $ready++ }
  }
  Write-Host ("  Ready {0}/{1}  ({2})" -f $ready, $names.Count, (Get-Date -Format "HH:mm:ss"))
  if ($ready -eq $names.Count) { break }
  if ((Get-Date) -gt $deadline) {
    Write-Host "Qua $timeoutSec giay van chua du pod. Xem: kubectl -n $ns get pods; kubectl -n $ns get events --sort-by=.lastTimestamp" -ForegroundColor Red
    exit 1
  }
  Start-Sleep 10
}

# 5) Dashboard
Step "5/5 Kiem tra dashboard"
$ok = $false
for ($i = 0; $i -lt 12; $i++) {
  try {
    $code = (Invoke-WebRequest http://localhost:8080 -UseBasicParsing -TimeoutSec 5).StatusCode
    if ($code -eq 200) { $ok = $true; break }
  } catch { }
  Start-Sleep 5
}
if ($ok) {
  Write-Host "Dashboard san sang: http://localhost:8080" -ForegroundColor Green
  Start-Process "http://localhost:8080"
} else {
  Write-Host "Pod da Running nhung http://localhost:8080 chua tra 200. Doi them 1-2 phut roi thu lai." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Demo streaming (nap ham roi gui chuyen mo phong, doi -name va -prefix moi lan):"
Write-Host '  . .\k8s\demo-functions.ps1'
Write-Host '  Run-Sim -name sim-demo1 -count 10 -prefix "D"'
Write-Host "Dung chay lai producer-api (moi lan ton 1/100 request moi thang)."
