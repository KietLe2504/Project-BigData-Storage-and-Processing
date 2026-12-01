"""Windows Producer: mock first, then real AviationStack. Defaults to *one* poll."""
import argparse
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import time
from dotenv import load_dotenv
from kafka import KafkaProducer
from api_client import fetch_flights, ApiRequestError
from producer_runtime import RequestBudget, producer_lock, save_json
from flight_schema import normalize_flight, utc_now

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / '.env')
STATE_FILE = ROOT / 'state' / 'producer_state.json'


def mock_flights():
    date = datetime.now(timezone.utc).date().isoformat()
    return [
        {'flight_date': date, 'flight_status': 'active',
         'airline': {'iata': 'AA', 'name': 'Simulated Airline AA'}, 'flight': {'iata': 'AA100'},
         'departure': {'iata': 'JFK', 'scheduled': f'{date}T12:00:00+00:00', 'actual': None, 'delay': 10},
         'arrival': {'iata': 'LAX', 'scheduled': f'{date}T18:00:00+00:00', 'actual': None, 'delay': None}},
        {'flight_date': date, 'flight_status': 'landed',
         'airline': {'iata': 'DL', 'name': 'Simulated Airline DL'}, 'flight': {'iata': 'DL200'},
         'departure': {'iata': 'LAX', 'scheduled': f'{date}T10:00:00+00:00', 'actual': None, 'delay': 0},
         'arrival': {'iata': 'SFO', 'scheduled': f'{date}T11:30:00+00:00', 'actual': None, 'delay': -5}},
    ]


def load_state():
    if STATE_FILE.exists():
        try:
            value = json.loads(STATE_FILE.read_text(encoding='utf-8'))
            if isinstance(value, dict):
                return value
        except (ValueError, OSError):
            print('WARNING: unreadable state; previous observations may be replayed')
    return {}


def save_state(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix('.tmp')
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
    tmp.replace(STATE_FILE)


def send_batch(mode, producer, state, *, publish_mode='changes', max_pages=1, budget=None):
    records, pagination = (mock_flights(), {}) if mode == 'mock' else fetch_flights(
        max_pages=max_pages, before_request=budget.reserve if budget else None)
    source = 'simulated' if mode == 'mock' else 'aviationstack'
    now = utc_now()
    sent, unchanged, invalid, changed, duplicates = 0, 0, 0, 0, 0
    seen = set()
    topic = os.environ.get('KAFKA_TOPIC', 'flight-realtime')
    for raw in records:
        event = normalize_flight(raw, source=source, observed_at=now)
        if event is None:
            invalid += 1
            continue
        # Keep independent dedup state for real and mock observations.
        state_key = source + ':' + event['flight_key']
        if event['flight_key'] in seen:
            duplicates += 1
            continue
        seen.add(event['flight_key'])
        state_changed = state.get(state_key) != event['state_fingerprint']
        changed += int(state_changed)
        unchanged += int(not state_changed)
        if not state_changed and publish_mode == 'changes':
            continue
        event['publication_mode'] = publish_mode
        event['state_changed'] = state_changed
        # Wait for broker ack before updating saved state.
        metadata = producer.send(topic, key=event['flight_key'].encode('utf-8'),
                                 value=event).get(timeout=20)
        state[state_key] = event['state_fingerprint']
        save_state(state)
        sent += 1
        print(f"SENT source={source} flight={event['flight_iata']} partition={metadata.partition} offset={metadata.offset}")
    producer.flush(timeout=20)
    total = pagination.get('total')
    if isinstance(total, int) and total > len(records):
        print(f'WARNING: fetched only {len(records)} of {total} reported flights (bounded pagination)')
    result = {'source': source, 'observed_at': now, 'publish_mode': publish_mode, 'returned': len(records),
              'published': sent, 'changed': changed, 'unchanged': unchanged, 'invalid': invalid,
              'duplicates': duplicates, **pagination}
    print('POLL ' + ' '.join(f'{key}={value}' for key, value in result.items()), flush=True)
    return result


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mode', choices=['mock', 'api'], default='mock')
    parser.add_argument('--loop', action='store_true')
    parser.add_argument('--publish-mode', choices=['changes', 'snapshots'], default='changes')
    parser.add_argument('--interval-seconds', type=int, default=int(os.environ.get('POLL_INTERVAL_SECONDS', '43200')))
    parser.add_argument('--max-polls', type=int)
    parser.add_argument('--max-requests', type=int, help='Hard API request cap for this process, including failed attempts/pages')
    parser.add_argument('--max-pages', type=int, default=1)
    parser.add_argument('--plan', action='store_true', help='Show configuration; do not contact API or Kafka')
    args = parser.parse_args(argv)
    if args.loop and args.interval_seconds < 60:
        parser.error('API/mock loop interval must be at least 60 seconds')
    if not 1 <= args.max_pages <= 100:
        parser.error('max-pages must be between 1 and 100')
    if args.max_polls is not None and args.max_polls < 1:
        parser.error('max-polls must be positive')
    if args.max_requests is not None and args.max_requests < 1:
        parser.error('max-requests must be positive')
    if args.mode == 'api' and args.loop and args.max_requests is None:
        parser.error('API loop requires --max-requests based on your available account quota')
    return args


def main(argv=None):
    args = parse_args(argv)
    if not args.plan:
        try:
            owner = json.loads((ROOT/'state'/'producer_status.json').read_text(encoding='utf-8'))
            age = time.time() - datetime.fromisoformat(owner['updated_at'].replace('Z', '+00:00')).timestamp()
            if owner.get('runtime_mode') == 'daemon' and owner.get('state') != 'stopped' and -5 <= age < 90:
                print('Background M3 owns collection. Use configure_background_streaming.ps1 instead of starting a second producer.')
                return 1
        except (OSError, ValueError, KeyError, TypeError):
            pass
    request_limit = args.max_requests if args.max_requests is not None else args.max_pages
    config = {'mode': args.mode, 'publish_mode': args.publish_mode, 'interval_seconds': args.interval_seconds,
              'loop': args.loop, 'max_polls': args.max_polls, 'session_request_budget': request_limit,
              'max_pages_per_poll': args.max_pages, 'departure_iata': os.environ.get('AVIATIONSTACK_DEP_IATA', 'JFK'),
              'page_limit': os.environ.get('AVIATIONSTACK_LIMIT', '25'),
              'target_pipeline': os.environ.get('M3_TARGET_PIPELINE')}
    if args.plan:
        print(json.dumps(config, indent=2)); return 0
    print('CONFIG ' + json.dumps(config), flush=True)
    print('Budget covers this process only, not prior requests or other applications. API snapshots are a limited sample.', flush=True)
    budget = RequestBudget(request_limit)
    status_file = ROOT / 'state' / 'producer_status.json'
    status = {**config, 'source': 'aviationstack' if args.mode == 'api' else 'simulated',
              'pid': os.getpid(), 'started_at': utc_now(), 'state': 'starting', 'polls': 0,
              'requests_used': 0, 'requests_remaining': budget.remaining, 'last_success_at': None,
              'next_poll_at': None, 'last_result': None}
    def report(**fields):
        status.update(**fields, updated_at=utc_now(), requests_used=budget.used, requests_remaining=budget.remaining)
        save_json(status_file, status)
    with producer_lock(ROOT / 'state' / 'producer.lock'):
        producer = None
        exit_code, reason = 0, 'completed'
        try:
            report()
            producer = KafkaProducer(
                bootstrap_servers=os.environ.get('KAFKA_BOOTSTRAP_SERVERS', 'localhost:29092'),
                acks='all', retries=3, key_serializer=lambda k: k,
                value_serializer=lambda v: json.dumps(v, ensure_ascii=False).encode('utf-8'),
                request_timeout_ms=30000, max_block_ms=30000)
            state = load_state()
            while True:
                if args.mode == 'api' and budget.remaining <= 0:
                    reason = 'session_request_budget_exhausted'; break
                status['polls'] += 1
                report(state='polling', next_poll_at=None, last_attempt_at=utc_now())
                try:
                    result = send_batch(args.mode, producer, state, publish_mode=args.publish_mode,
                                        max_pages=min(args.max_pages, budget.remaining) if args.mode == 'api' else 1,
                                        budget=budget)
                    report(last_success_at=utc_now(), last_result=result, last_error=None)
                except Exception as exc:
                    safe = str(exc) if isinstance(exc, (ApiRequestError,)) else type(exc).__name__ + ': check API/Kafka connectivity'
                    print('POLL FAILED: ' + safe, flush=True)
                    report(last_error=safe)
                    if not args.loop or (isinstance(exc, ApiRequestError) and exc.fatal):
                        exit_code, reason = 1, 'poll_failed'; break
                if not args.loop or (args.max_polls is not None and status['polls'] >= args.max_polls):
                    reason = 'poll_limit_reached'; break
                if args.mode == 'api' and budget.remaining <= 0:
                    reason = 'session_request_budget_exhausted'; break
                next_poll = datetime.now(timezone.utc) + timedelta(seconds=args.interval_seconds)
                report(state='waiting', next_poll_at=next_poll.isoformat())
                time.sleep(args.interval_seconds)
        except KeyboardInterrupt:
            reason = 'operator_stopped'
        except Exception:
            reason, exit_code = 'producer_failed', 1
            print('Producer failed; check Kafka connectivity and local state/log permissions.', flush=True)
        finally:
            report(state='stopped', next_poll_at=None, stop_reason=reason)
            if producer is not None:
                producer.close(timeout=20)
    return exit_code


if __name__ == '__main__':
    raise SystemExit(main())
