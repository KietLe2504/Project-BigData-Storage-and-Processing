"""Read-only real-data reconciliation. Does not call AviationStack or write MongoDB."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
from urllib.request import urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pymongo import MongoClient
from m5.config import Settings
from m5.metrics import summarize
from m5.queries import active_run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--api', default='http://localhost:8000')
    parser.add_argument('--mongo-uri', default=None)
    parser.add_argument('--database', default=None)
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1]/'evidence/web_migration/reconciliation.json')
    args = parser.parse_args()
    settings = Settings.from_env()
    client = MongoClient(args.mongo_uri or settings.uri, tz_aware=True, serverSelectionTimeoutMS=5000)
    db = client[args.database or settings.database]
    checks = []
    def get(path):
        with urlopen(args.api.rstrip('/')+'/api/v1/'+path, timeout=30) as response:
            return json.loads(response.read())
    try:
        run = active_run(db)
        if not run:
            raise SystemExit('No published snapshot; real historical validation is unavailable.')
        totals = summarize(db.kpi_month_overall.find({'snapshot_id': run['_id']}, {'_id': 0}))
        actual = get('historical/overview')
        for key, expected in totals.items():
            value = actual['data']['totals'].get(key)
            ok = value == expected or (isinstance(value, (int, float)) and isinstance(expected, (int, float)) and abs(value-expected) < 1e-9)
            checks.append({'check': 'overview.'+key, 'ok': ok, 'expected': expected, 'actual': value})
        inventory = {table['suggested_collection']: db[table['suggested_collection']].count_documents({'snapshot_id': run['_id']})
                     for table in run['manifest']['tables']}
        for table in run['manifest']['tables']:
            checks.append({'check': table['suggested_collection']+'.rows', 'ok': inventory[table['suggested_collection']] == table['rows']})
        catalogs = get('streaming/catalog')['data']['catalog']
        streaming = []
        for cat in catalogs:
            from urllib.parse import urlencode
            path = 'streaming/windows?'+urlencode({'source': cat['source'], 'pipeline': cat['pipeline'], 'hours': 0})
            result = get(path)
            from m5.stream_data import fetch_windows, summarize_windows
            rows, report = fetch_windows(db, cat['source'], cat['pipeline'])
            selected = [r for r in rows if r['scope'] == 'all']
            if selected:
                latest = max(r['window_start_utc'] for r in selected)
                expected = summarize_windows([r for r in selected if r['window_start_utc'] == latest])
                checks.append({'check': 'stream.'+cat['pipeline']+'.totals', 'ok': all(result['data']['totals'].get(k) == v for k, v in expected.items())})
            streaming.append({'source': cat['source'], 'pipeline': cat['pipeline'], 'documents': cat['documents'],
                              'selected_window': result['meta']['window_start'], 'totals': result['data']['totals']})
        report = {'checked_at_utc': datetime.now(timezone.utc).isoformat(), 'snapshot_id': run['_id'],
                  'inventory': inventory, 'historical_flights': totals['flights'], 'checks': checks,
                  'passed': all(c['ok'] for c in checks), 'streaming': streaming,
                  'aviationstack_requests': 0, 'mongo_writes': 0}
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        print(json.dumps({'passed': report['passed'], 'checks': len(checks), 'historical_flights': totals['flights'],
                          'historical_documents': sum(inventory.values()), 'pipelines': len(streaming)}, ensure_ascii=False))
        return 0 if report['passed'] else 1
    finally:
        client.close()


if __name__ == '__main__':
    raise SystemExit(main())
