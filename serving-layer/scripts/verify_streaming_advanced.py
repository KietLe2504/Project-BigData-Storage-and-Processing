"""Read-only reconciliation of real Streaming chart supplements; no provider calls."""
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from pymongo import MongoClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from m5.stream_distribution import validate_distribution


def main():
    root = Path(__file__).resolve().parents[2]
    source, pipeline = 'aviationstack','m4-flight-snapshots-1m-v1'
    mongo = MongoClient('mongodb://127.0.0.1:27017',serverSelectionTimeoutMS=5000,tz_aware=True)
    checks = []
    try:
        docs = list(mongo.aero_m5.stream_window_kpi.find({'source':source,'pipeline_id':pipeline}))
        stats = [d for d in docs if 'departure_distribution' in d]
        for d in stats:
            distribution = validate_distribution(d['departure_distribution'],d)
            bins = distribution['bins']
            assert d['on_time'] == distribution['below_range'] + sum(b['n'] for b in bins if b['bucket'] < 15)
            assert d['delayed15'] == distribution['above_range'] + sum(b['n'] for b in bins if b['bucket'] >= 15)
            assert d['delayed60'] == distribution['above_range'] + sum(b['n'] for b in bins if b['bucket'] >= 60)
        checks.append({'check':'all stored distributions reconcile with valid-delay counts/thresholds','ok':bool(stats),'documents':len(stats)})
        with urlopen('http://localhost:8000/api/v1/streaming/windows?source='+source+'&pipeline='+pipeline,timeout=30) as response:
            body = json.load(response)
        d = body['data']['profile']['distribution']
        assert d['complete']
        assert sum(b['n'] for b in d['bins']) + d['below_range'] + d['above_range'] == body['data']['totals']['dep_n']
        current = next(r for r in docs if r['scope']=='all' and r['window_start_utc'].isoformat().replace('+00:00','Z')==body['meta']['window_start'])
        assert d['statistics'][0]['median'] == current['departure_distribution']['median']
        checks.append({'check':'API selected-window histogram and exact median match MongoDB','ok':True})
        state = json.loads((root/'streaming-layer/state/producer_status.json').read_text())
        config = json.loads((root/'streaming-layer/state/automation_config.json').read_text())
        assert config['monthly_request_limit']==60 and config['interval_seconds']==43200
        assert 0 <= state['requests_used'] <= 60 and state.get('next_poll_at')
        checks.append({'check':'existing 60/month, 12-hour schedule and current reservation unchanged','ok':True})
        report = dict(passed=all(c['ok'] for c in checks),checked_at_utc=datetime.now(timezone.utc).isoformat(),
                      source=source,pipeline=pipeline,documents=len(docs),distribution_documents=len(stats),
                      selected_window=body['meta']['window_start'],totals=body['data']['totals'],
                      selected_statistics=d['statistics'],requests_used=state['requests_used'],next_poll_at=state['next_poll_at'],
                      aviationstack_requests=0,mongo_writes=0,checks=checks)
        folder=root/'serving-layer/evidence/streaming_advanced';folder.mkdir(exist_ok=True,parents=True)
        (folder/'real-data.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:report[k] for k in ('passed','documents','distribution_documents','selected_window','requests_used','aviationstack_requests')},ensure_ascii=False))
    finally:
        mongo.close()


if __name__=='__main__':
    main()
