"""Read-only verification of the already running background stack; no provider call."""
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import subprocess
import time
from urllib.request import urlopen
from pymongo import MongoClient

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'serving-layer/evidence/background_streaming'
STATE=ROOT/'streaming-layer/state'
PIPELINE='m4-flight-snapshots-1m-v1'
DOCKER=shutil.which('docker') or shutil.which('docker.exe') or 'C:/Program Files/Docker/Docker/resources/bin/docker.exe'


def main():
    deadline=time.time()+150
    client=MongoClient('mongodb://127.0.0.1:27017',tz_aware=True,serverSelectionTimeoutMS=5000)
    report={}
    try:
        while time.time()<deadline:
            status=json.loads((STATE/'producer_status.json').read_text(encoding='utf-8'))
            if status['state']=='blocked' and (STATE/'automation_config.json').stat().st_mtime > datetime.fromisoformat(status['updated_at'].replace('Z','+00:00')).timestamp():
                time.sleep(2)
                continue
            if status['state']=='blocked':
                raise RuntimeError('Source is blocked; inspect sanitized producer status before trying again')
            result=status.get('last_result') or {}
            if status.get('last_success_at') and result:
                observed=datetime.fromisoformat(result['observed_at'].replace('Z','+00:00'))
                window=observed.replace(second=0,microsecond=0)
                overall=client.aero_m5.stream_window_kpi.find_one({'source':'aviationstack','pipeline_id':PIPELINE,
                    'scope':'all','window_start_utc':window})
                if result['published']==0 or overall:
                    break
            time.sleep(2)
        else:
            raise RuntimeError('No new complete API-to-Mongo window within the verification timeout')
        assert status['runtime_mode']=='daemon' and status['interval_seconds']==43200
        assert status['session_request_budget']==60 and status['requests_used']>=1
        assert status['requests_used']<=60 and status['target_pipeline']==PIPELINE
        inspected=json.loads(subprocess.check_output([DOCKER,'inspect','aero-m3-producer','aero-m4-worker'],encoding='utf-8'))
        containers=[{'name':x['Name'].lstrip('/'),'running':x['State']['Running'],
                     'health':x['State'].get('Health',{}).get('Status'),'restart_policy':x['HostConfig']['RestartPolicy']['Name']} for x in inspected]
        assert all(x['running'] and x['health']=='healthy' and x['restart_policy']=='unless-stopped' for x in containers)
        with urlopen('http://localhost:3000/api/v1/streaming/windows?source=aviationstack&pipeline='+PIPELINE,timeout=20) as response:
            body=json.load(response)
        assert body['data']['ingestion']['runtime_mode']=='daemon'
        assert body['data']['ingestion']['budget_scope']=='project_month_utc'
        report={'passed':True,'verified_at_utc':datetime.now(timezone.utc).isoformat(),
                'producer_state':status['state'],'budget_period':status['budget_period'],
                'requests_used_by_background_service':status['requests_used'],'project_monthly_limit':60,
                'interval_seconds':43200,'last_success_at':status['last_success_at'],'next_poll_at':status['next_poll_at'],
                'returned':result['returned'],'published':result['published'],'containers':containers,
                'new_mongo_window':str(window) if overall else None,
                'new_mongo_flights':overall['flights'] if overall else None,
                'latest_dashboard_window':body['meta']['window_start'],
                'new_data_pipeline':'AviationStack -> Kafka -> M4 background worker -> MongoDB -> dashboard API'}
        OUT.mkdir(parents=True,exist_ok=True)
        (OUT/'runtime.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps(report,ensure_ascii=False))
    finally:
        client.close()


if __name__=='__main__':main()
