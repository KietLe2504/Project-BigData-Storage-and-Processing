param(
    [ValidateSet('aviationstack', 'simulated')][string]$Source = 'aviationstack',
    [string]$Database = '',
    [string]$PipelineId = '',
    [string]$Checkpoint = '',
    [string]$BatchNetwork = '',
    [string]$WindowDuration = '5 minutes',
    [ValidateSet('earliest', 'latest')][string]$StartingOffsets = 'earliest',
    [switch]$InstallDependencies
)
. (Join-Path $PSScriptRoot 'common.ps1')
$AeroRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$AeroServingCompose = Join-Path $AeroRoot 'serving-layer\compose.yml'
function Invoke-AeroDocker {
    param([string[]]$Arguments)
    $AeroPreviousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $script:M5Docker @Arguments
        if ($LASTEXITCODE -ne 0) { throw ('Docker failed: ' + ($Arguments -join ' ')) }
    } finally { $ErrorActionPreference = $AeroPreviousPreference }
}
if ($WindowDuration -ne '5 minutes' -and (-not $Checkpoint -or -not $PipelineId)) {
    throw 'A different window size needs an explicit separate -PipelineId and -Checkpoint. Keep existing checkpoints.'
}
if (-not $Database) { $Database = if ($Source -eq 'simulated') { 'aero_m4_test' } else { 'aero_m5' } }
if (-not $PipelineId) { $PipelineId = if ($Source -eq 'simulated') { 'm4-flight-status-mock-v1' } else { 'm4-flight-status-v1' } }
if (-not $Checkpoint) {
    $AeroCheckpointName = if ($Source -eq 'simulated') { 'flight-status-mock-v1' } else { 'flight-status-v1' }
    $Checkpoint = 'hdfs://namenode:9000/aero/checkpoints/m4/' + $AeroCheckpointName
}
Invoke-AeroDocker -Arguments @('info', '--format', '{{.ServerVersion}}')
$AeroBackgroundWorker = Invoke-AeroDocker -Arguments @('ps', '--filter', 'name=^/aero-m4-worker$', '--format', '{{.Names}}')
if ($AeroBackgroundWorker) { throw 'Background M4 is running. Use the background streaming controls; do not start a second checkpoint writer.' }
$AeroSparkInfo = Invoke-AeroDocker -Arguments @('inspect', 'aero-spark') | ConvertFrom-Json
$AeroNameInfo = Invoke-AeroDocker -Arguments @('inspect', 'aero-namenode') | ConvertFrom-Json
if (-not $AeroSparkInfo[0].State.Running) { throw 'Start the batch services before M4.' }
if (-not $BatchNetwork) {
    $AeroNameNetworks = @($AeroNameInfo[0].NetworkSettings.Networks.PSObject.Properties.Name)
    $AeroSharedNetworks = @($AeroSparkInfo[0].NetworkSettings.Networks.PSObject.Properties.Name |
        Where-Object { $AeroNameNetworks -contains $_ })
    if ($AeroSharedNetworks.Count -ne 1) { throw 'Specify -BatchNetwork explicitly.' }
    $BatchNetwork = $AeroSharedNetworks[0]
}
$AeroMongoId = Invoke-AeroDocker -Arguments @('compose', '-f', $AeroServingCompose, 'ps', '-q', 'mongo')
if (-not $AeroMongoId) { throw 'Run serving-layer/scripts/start_m5.ps1 first.' }
foreach ($AeroTarget in @(@{Id=$AeroMongoId; Alias='mongo'}, @{Id='aero-kafka'; Alias='kafka'})) {
    $AeroInfo = Invoke-AeroDocker -Arguments @('inspect', $AeroTarget.Id) | ConvertFrom-Json
    if (-not $AeroInfo[0].State.Running) { throw ($AeroTarget.Alias + ' is not running.') }
    if (@($AeroInfo[0].NetworkSettings.Networks.PSObject.Properties.Name) -notcontains $BatchNetwork) {
        Invoke-AeroDocker -Arguments @('network', 'connect', '--alias', $AeroTarget.Alias, $BatchNetwork, $AeroTarget.Id)
    }
}
Invoke-AeroDocker -Arguments @('exec', 'aero-spark', 'ls', '/opt/serving-layer/m5/stream_health.py')
& $script:M5Docker exec aero-spark python3 -c 'import importlib.util; exit(0 if importlib.util.find_spec(''pymongo'') else 1)'
if ($LASTEXITCODE -ne 0) {
    if (-not $InstallDependencies) { throw 'PyMongo missing. Re-run with -InstallDependencies or install pymongo==4.10.1 in Spark.' }
    Invoke-AeroDocker -Arguments @('exec', '-u', 'root', 'aero-spark', 'python3', '-m', 'pip', 'install', 'pymongo==4.10.1')
}
$AeroEnvironment = @('-e', 'PYTHONPATH=/opt/serving-layer', '-e', 'M5_MONGO_URI=mongodb://mongo:27017',
    '-e', ('M5_DATABASE=' + $Database), '-e', ('M4_PIPELINE_ID=' + $PipelineId),
    '-e', ('M4_ALLOWED_SOURCES=' + $Source), '-e', ('M4_CHECKPOINT=' + $Checkpoint),
    '-e', ('M4_WINDOW_DURATION=' + $WindowDuration), '-e', ('M4_STARTING_OFFSETS=' + $StartingOffsets),
    '-e', 'M4_KAFKA_BOOTSTRAP=kafka:9092', '-e', 'M4_KAFKA_TOPIC=flight-realtime')
$AeroHealth = Invoke-AeroDocker -Arguments (@('exec', '-u', 'root') + $AeroEnvironment +
    @('aero-spark', 'python3', '-m', 'm5.stream_health', '--source', $Source, '--pipeline', $PipelineId, '--preflight', '--processes')) |
    ConvertFrom-Json
if (@($AeroHealth.m4_processes).Count -gt 0) {
    $AeroHealth.m4_processes | Format-Table
    throw 'An M4 job is already running in Spark. Stop it before starting another query; do not delete checkpoints.'
}
$AeroSafeMode = Invoke-AeroDocker -Arguments @('exec', '-u', 'root', 'aero-namenode', 'hdfs', 'dfsadmin', '-safemode', 'get')
if (($AeroSafeMode -join ' ') -notmatch 'Safe mode is OFF') { throw 'HDFS is in safe mode; diagnose NameNode first.' }
Invoke-AeroDocker -Arguments @('exec', '-u', 'root', 'aero-namenode', 'hdfs', 'dfs', '-mkdir', '-p', '/aero/checkpoints/m4')
Invoke-AeroDocker -Arguments @('exec', 'aero-kafka', '/opt/kafka/bin/kafka-topics.sh', '--bootstrap-server',
    'kafka:9092', '--describe', '--topic', 'flight-realtime')
Write-Host ('Starting M4: source=' + $Source + '; database=' + $Database + '; checkpoint=' + $Checkpoint)
Write-Host 'Keep this terminal open. Existing Kafka messages are used; this script does not call the API.'
Invoke-AeroDocker -Arguments (@('exec', '-u', 'root') + $AeroEnvironment + @('aero-spark',
    '/opt/spark/bin/spark-submit', '--master', 'local[2]', '--driver-memory', '2g',
    '--conf', 'spark.jars.ivy=/tmp/.ivy2', '--packages', 'org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3',
    '/opt/spark_jobs/m4_flight_status.py'))
