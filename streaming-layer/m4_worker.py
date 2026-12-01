"""Resident M4 supervisor: readiness probes, one writer lease and graceful shutdown."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
from urllib.request import urlopen
from kafka.admin import KafkaAdminClient, NewTopic
from kafka.errors import TopicAlreadyExistsError
from pymongo import MongoClient
from producer_runtime import producer_lock, save_json

STATE = Path('/app/state')
STATUS = STATE/'m4_status.json'
QUERY = STATE/'m4_query.json'
PIPELINE = os.environ.get('M4_PIPELINE_ID', 'm4-flight-snapshots-1m-v1')
SOURCE = os.environ.get('M4_ALLOWED_SOURCES', 'aviationstack')


def report(state, reason=None):
    save_json(STATUS, {'state': state, 'reason': reason, 'pid': os.getpid(),
                      'updated_at': datetime.now(timezone.utc).isoformat(),
                      'pipeline_id': PIPELINE, 'source': SOURCE,
                      'database': os.environ.get('M5_DATABASE', 'aero_m5')})


def healthy():
    try:
        value = json.loads(STATUS.read_text())
        age = time.time()-datetime.fromisoformat(value['updated_at']).timestamp()
        os.kill(value['pid'], 0)
        return value['state'] == 'ready' and -5 <= age < 90
    except (OSError, ValueError, KeyError, TypeError):
        return False


def preflight():
    with urlopen('http://namenode:9870/jmx?qry=Hadoop:service=NameNode,name=NameNodeInfo', timeout=5) as response:
        info = json.load(response)['beans'][0]
    if info.get('Safemode') or not json.loads(info.get('LiveNodes', '{}')):
        raise RuntimeError('HDFS is not write-ready')
    client = MongoClient(os.environ['M5_MONGO_URI'], serverSelectionTimeoutMS=5000)
    try:
        client.admin.command('ping')
    finally:
        client.close()
    admin = KafkaAdminClient(bootstrap_servers=os.environ.get('M4_KAFKA_BOOTSTRAP', 'kafka:9092'),
                             request_timeout_ms=10000, api_version_auto_timeout_ms=5000)
    try:
        try:
            admin.create_topics([NewTopic(os.environ.get('M4_KAFKA_TOPIC', 'flight-realtime'), 3, 1)])
        except TopicAlreadyExistsError:
            pass
    finally:
        admin.close()


def query_ready(started):
    try:
        value = json.loads(QUERY.read_text())
        age = time.time()-datetime.fromisoformat(value['updated_at']).timestamp()
        return QUERY.stat().st_mtime >= started and value['active'] and value.get('ready', False) and -5 <= age < 60 and value['pipeline_id'] == PIPELINE
    except (OSError, ValueError, KeyError, TypeError):
        return False


def main():
    if '--healthcheck' in sys.argv:
        return 0 if healthy() else 1
    stopped = False
    child = None
    def stop(*_):
        nonlocal stopped
        stopped = True
        if child and child.poll() is None:
            os.killpg(child.pid, signal.SIGTERM)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    with producer_lock(STATE/'m4_worker.lock'):
        try:
            while not stopped:
                report('waiting', 'dependencies')
                try:
                    preflight()
                except Exception:
                    print('M4_WAIT: waiting for writable HDFS, Kafka and MongoDB', flush=True)
                    for _ in range(10):
                        if stopped:
                            break
                        time.sleep(1)
                    continue
                started = time.time()
                report('starting')
                command = ['/opt/spark/bin/spark-submit', '--master', 'local[2]', '--driver-memory',
                           os.environ.get('M4_DRIVER_MEMORY', '2g'), '--conf', 'spark.jars.ivy=/opt/spark/ivy',
                           '--packages', 'org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3',
                           '/app/m4_flight_status.py']
                child = subprocess.Popen(command, start_new_session=True)
                while child.poll() is None and not stopped:
                    report('ready' if query_ready(started) else 'starting')
                    for _ in range(5):
                        if stopped or child.poll() is not None:
                            break
                        time.sleep(1)
                if stopped:
                    break
                print('M4_RESTART: driver exited; keeping the existing HDFS checkpoint', flush=True)
                report('waiting', 'driver_restart')
                for _ in range(10):
                    if stopped:
                        break
                    time.sleep(1)
        finally:
            if child and child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(timeout=35)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                    child.wait(timeout=5)
            report('stopped', 'operator_stopped')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
