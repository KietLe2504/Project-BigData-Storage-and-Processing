# demo-functions.ps1 - các hàm trợ giúp cho thí nghiệm streaming trên Kubernetes (namespace aero).
# Dùng:  Set-Location "F:\Data Storage and Processing\batch-layer"
#        . .\k8s\demo-functions.ps1        (có dấu chấm và dấu cách ở đầu: nạp hàm vào cửa sổ hiện tại)

function Show-PodRestarts {
  kubectl -n aero get pods -o custom-columns=NAME:.metadata.name,STATUS:.status.phase,RESTARTS:.status.containerStatuses[0].restartCount,LAST_END:.status.containerStatuses[0].lastState.terminated.finishedAt,REASON:.status.containerStatuses[0].lastState.terminated.reason
}

function Run-Sim($name, $count = 20, $late = 0, $prefix = "S") {
  kubectl -n aero delete job $name --ignore-not-found | Out-Null
  $yaml = @"
apiVersion: batch/v1
kind: Job
metadata:
  name: $name
  namespace: aero
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: sim
          image: k3d-aero-registry.localhost:5000/aero-producer:0.2.0
          command: ["python", "sim_producer.py", "--count", "$count", "--late-minutes", "$late", "--prefix", "$prefix"]
          env:
            - name: KAFKA_BOOTSTRAP_SERVERS
              value: kafka:9092
          resources:
            requests: {cpu: 50m, memory: 128Mi}
            limits: {cpu: 500m, memory: 256Mi}
"@
  $yaml | kubectl apply -f - | Out-Null
  kubectl -n aero wait --for=condition=complete job/$name --timeout=180s | Out-Null
  kubectl -n aero logs job/$name --tail 3
}

function Mongo-Demo($js) { kubectl -n aero exec mongo-0 -- mongosh --quiet --eval $js }

function Show-Windows {
  Mongo-Demo 'db.getSiblingDB(''aero_m5_demo'').stream_window_kpi.find({$expr:{$eq:[{$size:{$objectToArray:''$dimensions''}},0]}}).sort({window_start:1}).forEach(d=>print(d.window_start,d.window_end,''rev=''+d.revision,''flights=''+d.metrics.flights))'
  Mongo-Demo 'let s=0; db.getSiblingDB(''aero_m5_demo'').stream_window_kpi.find({$expr:{$eq:[{$size:{$objectToArray:''$dimensions''}},0]}}).forEach(d=>s+=d.metrics.flights); print(''TỔNG flights (nhóm all): ''+s)'
  Mongo-Demo 'print(''Tổng document: ''+db.getSiblingDB(''aero_m5_demo'').stream_window_kpi.countDocuments())'
}

function Get-AllFlights {
  $v = Mongo-Demo 'let s=0; db.getSiblingDB(''aero_m5_demo'').stream_window_kpi.find({$expr:{$eq:[{$size:{$objectToArray:''$dimensions''}},0]}}).forEach(d=>s+=d.metrics.flights); print(s)'
  return [int]("$v".Trim())
}

function Get-Docs {
  $v = Mongo-Demo 'print(db.getSiblingDB(''aero_m5_demo'').stream_window_kpi.countDocuments())'
  return [int]("$v".Trim())
}

function Get-BatchIds($tail = 300) {
  $m = kubectl -n aero logs deploy/m4-streaming --tail $tail 2>$null | Select-String "M4 batch_id=(\d+)"
  return @($m | ForEach-Object { [int]$_.Matches[0].Groups[1].Value })
}

function Test-M4Recovery {
  $base       = Get-AllFlights
  $docsBefore = Get-Docs
  $idsBefore  = Get-BatchIds
  $lastBefore = ($idsBefore | Select-Object -Last 1)
  Write-Host "--- Mốc: flights=$base documents=$docsBefore batch_id_cuối=$lastBefore"
  kubectl -n aero exec namenode-0 -- sh -c "hdfs dfs -ls /aero/checkpoints/m4/demo-v1/commits | tail -3" | Out-Host

  $t0 = Get-Date
  kubectl -n aero delete pod -l app=m4-streaming --wait=false | Out-Host
  Write-Host "--- Đã xóa pod M4. Gửi 30 chuyến trong lúc M4 không chạy..."
  Run-Sim -name sim-d -count 15 -late 0 -prefix D | Out-Host
  Run-Sim -name sim-e -count 15 -late 0 -prefix E | Out-Host

  $target = $base + 30
  for ($i = 0; $i -lt 60; $i++) {
    $now = Get-AllFlights
    $sec = [math]::Round(((Get-Date) - $t0).TotalSeconds)
    Write-Host "    t=$sec s: flights=$now (mục tiêu $target)"
    if ($now -ge $target) { break }
    Start-Sleep -Seconds 10
  }
  $recSec   = [math]::Round(((Get-Date) - $t0).TotalSeconds)
  $final    = Get-AllFlights
  $idsAfter = Get-BatchIds
  $firstAfter = ($idsAfter | Select-Object -First 1)
  Write-Host "--- Kết quả"
  Write-Host "    Thời gian từ lúc xóa pod đến lúc dữ liệu mới có trong MongoDB: $recSec giây"
  Write-Host "    flights: $base -> $final (kỳ vọng $target)"
  Write-Host "    documents: $docsBefore -> $(Get-Docs)"
  Write-Host "    batch_id: cuối trước khi xóa = $lastBefore, đầu tiên sau khi chạy lại = $firstAfter"
  Write-Host ("    Số chuyến: " + $(if ($final -eq $target) { "ĐÚNG (không mất, không trùng)" } elseif ($final -gt $target) { "THỪA $($final - $target) (nghi ngờ đếm trùng)" } else { "THIẾU $($target - $final)" }))
  kubectl -n aero exec namenode-0 -- sh -c "hdfs dfs -ls /aero/checkpoints/m4/demo-v1/commits | tail -3" | Out-Host
  kubectl -n aero logs deploy/m4-streaming --tail 400 | Select-String "M4_STARTED|unchanged_replays=[1-9]" | Select-Object -First 4 | Out-Host
}

function Get-Window($startIso) {
  $js = @'
const d=db.getSiblingDB('aero_m5_demo').stream_window_kpi.findOne({window_start:new Date('__START__'),$expr:{$eq:[{$size:{$objectToArray:'$dimensions'}},0]}});
print(d?('rev='+d.revision+' flights='+d.metrics.flights):'none')
'@
  $one = ($js.Replace('__START__', $startIso)) -replace "`r?`n", " "
  return ("$(Mongo-Demo $one)").Trim()
}

function Floor-Window($utc) {
  $w = [datetime]::new($utc.Year, $utc.Month, $utc.Day, $utc.Hour, ($utc.Minute - ($utc.Minute % 5)), 0)
  return $w.ToString("yyyy-MM-dd'T'HH:mm:ss.000'Z'", [cultureinfo]::InvariantCulture)
}

function Wait-Window($startIso, $pattern, $maxSec = 360) {
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalSeconds -lt $maxSec) {
    $w = Get-Window $startIso
    if ($w -match $pattern) { return [math]::Round(((Get-Date) - $t0).TotalSeconds) }
    Start-Sleep -Seconds 5
  }
  return -1
}

function Test-Watermark {
  kubectl -n aero get pods -l app=m4-streaming | Out-Host
  while ($true) {
    $t = (Get-Date).ToUniversalTime()
    $pos = ($t.Minute % 5) * 60 + $t.Second
    if ($pos -ge 90 -and $pos -lt 150) { break }
    Start-Sleep -Seconds 3
  }
  $tag  = "W" + (Get-Date).ToString("HHmm")
  $base = Get-AllFlights
  $win  = Floor-Window ((Get-Date).ToUniversalTime())
  Write-Host "--- Mốc: flights=$base; cửa sổ của F = $win"

  Run-Sim -name sim-wf -count 8 -late 0 -prefix "${tag}F" | Out-Host
  $sec = Wait-Window $win 'flights=8'
  Write-Host "--- F: cửa sổ $(Get-Window $win) sau $sec giây (-1 = không thấy trong 6 phút)"

  Run-Sim -name sim-wl -count 8 -late 1  -prefix "${tag}L" | Out-Host
  Run-Sim -name sim-wx -count 8 -late 20 -prefix "${tag}X" | Out-Host
  $sec2 = Wait-Window $win 'rev=2'
  Write-Host "--- L: cửa sổ $(Get-Window $win) sau $sec2 giây (-1 = không thấy rev=2)"
  Start-Sleep -Seconds 60

  $xStart = Floor-Window ((Get-Date).ToUniversalTime().AddMinutes(-20))
  $final  = Get-AllFlights
  Write-Host "--- Kết quả"
  Write-Host "    F (đúng giờ)           : $(Get-Window $win)  (kỳ vọng rev=1 flights=8, sau L: rev=2 flights=16)"
  Write-Host "    X (muộn 20 phút) cửa sổ $xStart : $(Get-Window $xStart)  (kỳ vọng: none)"
  Write-Host "    Tổng flights: $base -> $final (kỳ vọng $($base + 16))"
}
