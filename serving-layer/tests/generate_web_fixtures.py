"""Generate test-only API responses from a disposable simulated MongoDB database."""
import json
import os
from pathlib import Path
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pymongo import MongoClient
from fastapi.testclient import TestClient
from api.main import app, database
from m5.stream_writer import write_full_aggregate

client = MongoClient(os.environ.get('M5_TEST_MONGO_URI', 'mongodb://127.0.0.1:27017'), tz_aware=True)
name = 'aero_m5_test_' + uuid.uuid4().hex
db = client[name]
folder = Path(__file__).resolve().parents[1]/'web/tests/fixtures'
folder.mkdir(exist_ok=True)
row = {'pipeline_id': 'web-browser-fixture', 'source': 'simulated', 'revision': 0, 'dimensions': {},
       'window_start': '2026-11-29T23:55:00Z', 'window_end': '2026-11-30T00:00:00Z',
       'metrics': {'flights': 10, 'dep_n': 8, 'on_time': 5, 'delayed15': 3, 'delayed60': 1, 'cancelled': 1, 'sum_dep_delay': 125.5}}
app.dependency_overrides[database] = lambda: db
try:
    with TestClient(app) as http:
        write_full_aggregate(db, row)
        for filename, endpoint in [('metadata', 'metadata'), ('stream-v1', 'streaming/windows?source=simulated&pipeline=web-browser-fixture&hours=0')]:
            (folder/(filename+'.json')).write_text(json.dumps(http.get('/api/v1/'+endpoint).json(), ensure_ascii=False, indent=2), encoding='utf-8')
        write_full_aggregate(db, {**row, 'metrics': {**row['metrics'], 'flights': 11}})
        (folder/'stream-v2.json').write_text(json.dumps(http.get('/api/v1/streaming/windows?source=simulated&pipeline=web-browser-fixture&hours=0').json(), ensure_ascii=False, indent=2), encoding='utf-8')
finally:
    app.dependency_overrides.clear()
    client.drop_database(name)
    client.close()
print('Generated isolated simulated fixtures; serving database untouched.')
