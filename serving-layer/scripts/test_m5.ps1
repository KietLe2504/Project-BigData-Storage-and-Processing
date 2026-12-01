. (Join-Path $PSScriptRoot 'common.ps1')
# Dependencies are installed only in this disposable test container. Tests
# create/drop random aero_m5_test_* databases, never the serving database.
Invoke-M5Compose -Arguments @('run', '--rm', '--volume', ($script:M5Root + ':/app:ro'),
    '--volume', ((Join-Path (Split-Path $script:M5Root -Parent) 'batch-layer\spark_jobs\m4_flight_status.py') + ':/m4_source.py:ro'),
    '-e', 'M4_SOURCE_PATH=/m4_source.py', '-e', 'M5_TEST_MONGO_URI=mongodb://mongo:27017', 'loader', 'sh', '-c',
    'python -m pip install -r requirements-dev.txt && python -m pytest -q -p no:cacheprovider') -LogName 'test_m5.log'
