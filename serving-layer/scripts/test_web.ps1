. (Join-Path $PSScriptRoot 'common.ps1')
Invoke-M5Compose -Arguments @('-f','compose.web.yml','run','--rm','--no-deps',
    '--volume', ((Join-Path $script:M5Root 'tests') + ':/app/tests:ro'),
    '-e','M5_TEST_MONGO_URI=mongodb://mongo:27017','api','sh','-c',
    'python -m pip install --no-cache-dir pytest==8.4.2 httpx==0.28.1 && python -m pytest -q tests/test_web_api.py --basetemp=/tmp/aero-web-tests') -LogName 'test_web_api.log'
