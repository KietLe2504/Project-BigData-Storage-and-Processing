"""Exercise real Docker/Kafka/Spark/Mongo with isolated simulated data, no API key.

Creates then removes its own unique topic, checkpoint, containers, database and ledger volume.
Run using serving-layer/.venv-web Python after building the background images.
"""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import uuid
import sys
from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'serving-layer'))
TAG = uuid.uuid4().hex[:12]
DATABASE = 'aero_auto_test_' + TAG
PIPELINE = 'background-smoke-' + TAG
TOPIC = 'aero-background-smoke-' + TAG
CHECKPOINT = 'hdfs://namenode:9000/aero/checkpoints/m4/' + PIPELINE
WORKER = 'aero-m4-smoke-' + TAG
VOLUME = 'aero_m3_smoke_ledger_' + TAG
STATE = ROOT/'serving-layer/logs'/('background-smoke-' + TAG)
DOCKER = shutil.which('docker') or shutil.which('docker.exe') or 'C:/Program Files/Docker/Docker/resources/bin/docker.exe'
NETWORK = os.environ.get('AERO_BATCH_NETWORK', 'batch-layer_default')


def docker(*args, timeout=180, required=True):
    result = subprocess.run([DOCKER, *args], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=timeout)
    if required and result.returncode:
        raise RuntimeError('Docker step failed: ' + ' '.join(args[:4]) + '\n' + result.stderr[-2000:] + result.stdout[-2000:])
    return result.stdout


def wait_for(action, message, timeout=180):
    deadline = time.time()+timeout
    while time.time()<deadline:
        try:
            value = action()
            if value:
                return value
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(2)
    raise RuntimeError('Timed out: ' + message)


def read(name):
    return json.loads((STATE/name).read_text(encoding='utf-8'))


def main():
    STATE.mkdir(parents=True)
    (STATE/'automation_config.json').write_text(json.dumps({'enabled':True,'monthly_request_limit':3,
                                                          'interval_seconds':60,'resume_token':0}))
    mongo = MongoClient('mongodb://127.0.0.1:27017', serverSelectionTimeoutMS=5000, tz_aware=True)
    report = {'source':'simulated','database':DATABASE,'pipeline':PIPELINE,
              'aviationstack_requests':0,'started_at_utc':datetime.now(timezone.utc).isoformat()}
    try:
        before = mongo.aero_m5.stream_window_kpi.count_documents({})
        docker('run','-d','--init','--name',WORKER,'--network',NETWORK,
               '-e','M5_MONGO_URI=mongodb://mongo:27017','-e','M5_DATABASE='+DATABASE,
               '-e','M4_ALLOWED_SOURCES=simulated','-e','M4_PIPELINE_ID='+PIPELINE,
               '-e','M4_WINDOW_DURATION=1 minute','-e','M4_CHECKPOINT='+CHECKPOINT,
               '-e','M4_STARTING_OFFSETS=latest','-e','M4_KAFKA_BOOTSTRAP=kafka:9092',
               '-e','M4_KAFKA_TOPIC='+TOPIC,'-e','M4_HEALTH_FILE=/app/state/m4_query.json',
               '--mount','type=bind,source='+str(STATE)+',target=/app/state','aero-m4-worker:1.0.0')
        print('SMOKE: waiting for isolated M4',flush=True)
        wait_for(lambda: read('m4_status.json').get('state')=='ready','M4 ready')
        query_before = read('m4_query.json')
        producer_args = ['run','--rm','--network',NETWORK,
                         '-e','M3_MODE=mock','-e','M3_TARGET_PIPELINE='+PIPELINE,
                         '-e','KAFKA_BOOTSTRAP_SERVERS=kafka:9092','-e','KAFKA_TOPIC='+TOPIC,
                         '--mount','type=bind,source='+str(STATE)+',target=/app/state',
                         '--mount','type=volume,source='+VOLUME+',target=/var/lib/aero-producer',
                         'aero-m3-producer:1.0.0','python','background_producer.py','--once']
        first_log = docker(*producer_args)
        first = read('producer_status.json')
        assert first['last_result']['published']==2 and first['source']=='simulated'
        assert 'AUTO_POLL_OK' in first_log
        # A fresh container must use the same durable due time and publish nothing early.
        second_log = docker(*producer_args)
        second = read('producer_status.json')
        assert second['polls']==0 and 'AUTO_POLL_OK' not in second_log
        assert second['next_poll_at']==first['next_poll_at']
        print('SMOKE: Kafka received two observations; restart respected the schedule',flush=True)
        collection = mongo[DATABASE].stream_window_kpi
        wait_for(lambda: collection.count_documents({})==15,'15 grouped aggregate documents')
        overall = collection.find_one({'scope':'all'})
        assert overall['flights']==2 and overall['dep_n']==2 and overall['on_time']==2
        assert overall['source']=='simulated' and overall['pipeline_id']==PIPELINE
        from m5.stream_distribution import validate_distribution
        for doc in collection.find({}):
            validate_distribution(doc['departure_distribution'], doc)
        assert overall['departure_distribution']['n']==2
        identities = set(collection.distinct('_id'))
        docker('restart',WORKER,timeout=70)
        print('SMOKE: restarting M4 with the same checkpoint',flush=True)
        wait_for(lambda: read('m4_query.json').get('run_id')!=query_before['run_id'] and read('m4_status.json').get('state')=='ready','M4 checkpoint restart')
        assert set(collection.distinct('_id'))==identities
        assert collection.find_one({'scope':'all'})['flights']==2
        assert mongo.aero_m5.stream_window_kpi.count_documents({})==before
        report.update(passed=True, grouped_documents=15, total_flights=2,
                      producer_restart_kept_schedule=True, m4_restart_kept_checkpoint=True,
                      serving_database_unchanged=True, atomic_distributions_verified=True)
        print('SMOKE PASS: M3 -> Kafka -> M4 -> isolated MongoDB; both restarts verified',flush=True)
    finally:
        output=Path(os.environ.get('AERO_SMOKE_EVIDENCE', str(ROOT/'serving-layer/evidence/background_streaming')))
        output.mkdir(parents=True,exist_ok=True)
        (output/'smoke.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
        (output/'smoke-m4.log').write_text(docker('logs','--tail','180',WORKER,required=False),encoding='utf-8')
        cleanup = "from kafka.admin import KafkaAdminClient; c=KafkaAdminClient(bootstrap_servers='kafka:9092'); c.delete_topics(['"+TOPIC+"']); c.close()"
        docker('exec',WORKER,'python3','-c',cleanup,required=False,timeout=30)
        docker('rm','-f',WORKER,required=False)
        docker('volume','rm',VOLUME,required=False)
        assert DATABASE.startswith('aero_auto_test_')
        mongo.drop_database(DATABASE)
        docker('exec','-u','root','aero-namenode','hdfs','dfs','-rm','-r','-f','-skipTrash',CHECKPOINT,required=False)
        mongo.close()


if __name__=='__main__':
    main()
