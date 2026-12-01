"""Read-only stream diagnostics and evidence export; never calls AviationStack."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
from m5.mongo import connect
from m5.stream_data import fetch_windows, stream_catalog, input_record
from m5.stream_writer import normalize


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', choices=['aviationstack', 'simulated'], default='aviationstack')
    parser.add_argument('--pipeline', default='m4-flight-status-v1')
    parser.add_argument('--require-data', action='store_true')
    parser.add_argument('--processes', action='store_true')
    parser.add_argument('--preflight', action='store_true')
    parser.add_argument('--report', type=Path)
    parser.add_argument('--export', type=Path)
    args = parser.parse_args()
    normalize({'pipeline_id': 'contract-check', 'source': args.source, 'revision': 0, 'dimensions': {},
               'window_start': '2026-11-29T00:00:00Z', 'window_end': '2026-11-29T00:05:00Z',
               'metrics': {'flights': 2, 'dep_n': 2, 'on_time': 2, 'delayed15': 0, 'sum_dep_delay': 0.0}})
    client, db = connect()
    try:
        rows, report = fetch_windows(db, args.source, args.pipeline)
        output = {'checked_at_utc': datetime.now(timezone.utc), 'database': db.name,
                  'source': args.source, 'pipeline': args.pipeline, 'contract': 'PASS',
                  'valid_aggregate_documents': len(rows), 'query': report, 'catalog': stream_catalog(db)}
        if rows:
            output['latest_window_utc'] = rows[-1]['window_start_utc']
            output['latest_ingested_at'] = max((r['ingested_at'] for r in rows if r['ingested_at']), default=None)
        if args.processes:
            output['m4_processes'] = []
            for path in Path('/proc').glob('[0-9]*'):
                try:
                    if 'm4_flight_status.py' not in (path / 'cmdline').read_bytes().decode(errors='replace'):
                        continue
                    env = dict(item.split('=', 1) for item in (path / 'environ').read_bytes().decode(errors='replace').split('\0') if '=' in item)
                    output['m4_processes'].append({'pid': path.name, **{key: env.get(key) for key in (
                        'M5_DATABASE', 'M4_ALLOWED_SOURCES', 'M4_PIPELINE_ID', 'M4_CHECKPOINT')}})
                except (OSError, ValueError):
                    continue
        serialize = lambda v: v.isoformat() if isinstance(v, datetime) else str(v)
        text = json.dumps(output, indent=2, default=serialize)
        print(text)
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(text + '\n', encoding='utf-8')
        if args.export:
            args.export.parent.mkdir(parents=True, exist_ok=True)
            args.export.write_text(''.join(json.dumps(input_record(row), default=serialize) + '\n' for row in rows), encoding='utf-8')
        if args.require_data and (not rows or report['invalid']):
            raise SystemExit(2)
    finally:
        client.close()


if __name__ == '__main__':
    main()
