param([Parameter(Mandatory=$true)][string]$PipelineId)
. (Join-Path $PSScriptRoot 'common.ps1')
$AeroStopCode = @'
import os, signal
from pathlib import Path
pipeline = os.environ['M4_STOP_PIPELINE']
targets = []
for path in Path('/proc').glob('[0-9]*'):
    try:
        command = (path / 'cmdline').read_bytes()
        if b'm4_flight_status.py' not in command or b'org.apache.spark.deploy.SparkSubmit' not in command:
            continue
        environment = dict(item.split('=', 1) for item in (path / 'environ').read_bytes().decode(errors='replace').split('\0') if '=' in item)
        if environment.get('M4_PIPELINE_ID', 'm4-flight-status-v1') == pipeline:
            targets.append(int(path.name))
    except (OSError, ValueError):
        continue
for pid in targets:
    os.kill(pid, signal.SIGTERM)
print('M4 stop requested:', pipeline, 'driver_pids=', targets)
'@
$AeroStopCode | & $script:M5Docker exec -i -u root -e ('M4_STOP_PIPELINE=' + $PipelineId) aero-spark python3 -
if ($LASTEXITCODE -ne 0) { throw 'Could not request M4 shutdown.' }
Write-Host 'Checkpoint and MongoDB records are preserved. Wait for the old job to exit before starting another.'
