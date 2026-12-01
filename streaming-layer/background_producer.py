"""Resident M3 scheduler. Real HTTP remains disabled until local config enables it."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import signal
import time
from dotenv import load_dotenv

load_dotenv(os.environ.get('M3_SECRET_ENV', '/run/secrets/aviationstack.env'), override=False)
import producer
from api_client import ApiRequestError
from automation_budget import DurableBudget, MonthlyLimit, NotDue, next_month, period
from automation_config import read_config
from producer_runtime import producer_lock, save_json

ROOT = Path(__file__).resolve().parent
STATE = ROOT / 'state'
STATUS = STATE / 'producer_status.json'
CONFIG = STATE / 'automation_config.json'
LEDGER = Path(os.environ.get('M3_LEDGER', '/var/lib/aero-producer/requests.sqlite3'))


def iso(stamp=None):
    return datetime.fromtimestamp(time.time() if stamp is None else stamp, timezone.utc).isoformat().replace('+00:00', 'Z')


def worker_ready(path, pipeline, source, stamp):
    try:
        item = json.loads(Path(path).read_text(encoding='utf-8'))
        age = stamp - datetime.fromisoformat(item['updated_at'].replace('Z', '+00:00')).timestamp()
        return (item['state'] == 'ready' and -5 <= age <= 90 and
                item['pipeline_id'] == pipeline and item['source'] == source)
    except (OSError, ValueError, KeyError, TypeError):
        return False


def healthy(path=STATUS):
    try:
        value = json.loads(Path(path).read_text(encoding='utf-8'))
        age = time.time() - datetime.fromisoformat(value['updated_at'].replace('Z', '+00:00')).timestamp()
        os.kill(value['pid'], 0)
        return value.get('runtime_mode') == 'daemon' and value['state'] != 'stopped' and -5 <= age < 90
    except (OSError, ValueError, KeyError, TypeError):
        return False


class Reservation:
    def __init__(self, ledger, config):
        self.ledger, self.config = ledger, config

    def reserve(self):
        self.ledger.reserve(self.config['monthly_request_limit'], self.config['interval_seconds'], time.time())


class Scheduler:
    def __init__(self, ledger, *, mode='api'):
        self.ledger, self.mode = ledger, mode
        self.kafka = None
        self.state = producer.load_state()
        self.failures = 0
        self.status = {'runtime_mode': 'daemon', 'source': 'aviationstack' if mode == 'api' else 'simulated',
                       'target_pipeline': os.environ.get('M3_TARGET_PIPELINE', 'm4-flight-snapshots-1m-v1'),
                       'pid': os.getpid(), 'started_at': iso(), 'polls': 0,
                       'last_success_at': ledger.get('last_success_at'), 'last_result': None,
                       'publish_mode': 'snapshots', 'state': 'starting'}

    def report(self, config, *, state, reason=None, next_at=None, error=None):
        stamp = time.time()
        self.status.update(state=state, pause_reason=reason, next_poll_at=iso(next_at) if next_at else None,
                           updated_at=iso(stamp), interval_seconds=config['interval_seconds'],
                           requests_used=self.ledger.used(stamp), session_request_budget=config['monthly_request_limit'],
                           requests_remaining=max(0, config['monthly_request_limit']-self.ledger.used(stamp)),
                           budget_period=period(stamp), budget_scope='project_month_utc', last_error=error)
        save_json(STATUS, self.status)

    def tick(self, config):
        stamp = time.time()
        if not config['enabled']:
            self.report(config, state='paused', reason='disabled')
            return False
        resume = str(config['resume_token'])
        blocked = self.ledger.get('blocked_reason')
        if blocked and self.ledger.get('blocked_token') != resume:
            with self.ledger.transaction():
                self.ledger.put('blocked_reason', '')
            blocked = None
        if blocked:
            self.report(config, state='blocked', reason='provider_error', error=blocked)
            return False
        if self.mode == 'api' and self.ledger.used(stamp) >= config['monthly_request_limit']:
            self.report(config, state='quota_wait', reason='monthly_budget', next_at=max(next_month(stamp), self.ledger.due()))
            return False
        source = self.status['source']
        if not worker_ready(STATE/'m4_status.json', self.status['target_pipeline'], source, stamp):
            self.report(config, state='paused', reason='m4_unavailable')
            return False
        if stamp < self.ledger.due():
            self.report(config, state='waiting', next_at=self.ledger.due())
            return False
        try:
            if self.kafka is None:
                self.kafka = producer.KafkaProducer(
                    bootstrap_servers=os.environ.get('KAFKA_BOOTSTRAP_SERVERS', 'kafka:9092'),
                    acks='all', retries=3, key_serializer=lambda key: key,
                    value_serializer=lambda value: json.dumps(value, ensure_ascii=False).encode('utf-8'),
                    request_timeout_ms=30000, max_block_ms=30000)
            self.status['polls'] += 1
            self.report(config, state='polling')
            if self.mode == 'mock':
                # Simulation has no HTTP requests but still persists its next due time.
                self.ledger.defer(stamp + config['interval_seconds'])
            result = producer.send_batch(self.mode, self.kafka, self.state, publish_mode='snapshots',
                                         max_pages=1, budget=Reservation(self.ledger, config) if self.mode == 'api' else None)
            self.status.update(last_success_at=iso(), last_result=result)
            self.ledger.put('last_success_at', self.status['last_success_at'])
            self.failures = 0
            self.report(config, state='waiting', next_at=self.ledger.due())
            print('AUTO_POLL_OK source=' + source + ' published=' + str(result['published']), flush=True)
            self.close()
            return True
        except (NotDue, MonthlyLimit):
            self.report(config, state='waiting', next_at=max(self.ledger.due(), stamp + 10))
        except Exception as exc:
            fatal = isinstance(exc, ApiRequestError) and exc.fatal
            safe = str(exc) if isinstance(exc, ApiRequestError) else 'Kafka/source operation failed; inspect service connectivity'
            if fatal:
                with self.ledger.transaction():
                    self.ledger.put('blocked_reason', safe)
                    self.ledger.put('blocked_token', resume)
                self.report(config, state='blocked', reason='provider_error', error=safe)
            else:
                self.failures += 1
                delay = max(config['interval_seconds'], min(3600, 60 * 2 ** min(self.failures, 6)))
                self.ledger.defer(time.time() + delay)
                self.report(config, state='paused', reason='connection_error', error=safe, next_at=self.ledger.due())
            print('AUTO_POLL_FAILED fatal=' + str(fatal) + ' ' + safe, flush=True)
            if self.kafka is not None:
                try:
                    self.kafka.close(timeout=5)
                except Exception:
                    pass
                self.kafka = None
        return False

    def close(self):
        if self.kafka is not None:
            try:
                self.kafka.close(timeout=10)
            except Exception:
                pass
            self.kafka = None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--healthcheck', action='store_true')
    parser.add_argument('--once', action='store_true', help='One scheduler tick, used by isolated smoke tests')
    args = parser.parse_args()
    if args.healthcheck:
        return 0 if healthy() else 1
    mode = os.environ.get('M3_MODE', 'api')
    if mode not in ('api', 'mock'):
        raise ValueError('M3_MODE must be api or mock')
    stopping = False
    def stop(*_):
        nonlocal stopping
        stopping = True
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    config = {'enabled': False, 'interval_seconds': 43200, 'monthly_request_limit': 0, 'resume_token': 0}
    with producer_lock(STATE/'producer.lock'):
        ledger = None
        scheduler = None
        ledger_failed = False
        try:
            ledger = DurableBudget(LEDGER)
            scheduler = Scheduler(ledger, mode=mode)
            while not stopping:
                try:
                    config = read_config(CONFIG)
                except (OSError, ValueError, TypeError):
                    scheduler.report(config, state='paused', reason='invalid_config', error='Invalid or missing automation_config.json')
                else:
                    scheduler.tick(config)
                if args.once:
                    break
                # Short sleeps keep status fresh while waiting hours or an entire month.
                for _ in range(10):
                    if stopping:
                        break
                    time.sleep(1)
        except Exception:
            ledger_failed = True
            # Fail closed and keep an observable heartbeat. Recovery requires an operator
            # to restore the ledger and restart; never recreate a missing/corrupt ledger.
            while not stopping:
                save_json(STATUS, {'source': 'aviationstack' if mode == 'api' else 'simulated',
                                  'runtime_mode': 'daemon', 'pid': os.getpid(), 'state': 'blocked',
                                  'pause_reason': 'ledger_error', 'updated_at': iso(),
                                  'last_error': 'Persistent ledger unavailable; restore the volume before collecting',
                                  'target_pipeline': os.environ.get('M3_TARGET_PIPELINE', 'm4-flight-snapshots-1m-v1')})
                if args.once:
                    break
                for _ in range(10):
                    if stopping:
                        break
                    time.sleep(1)
        finally:
            if scheduler:
                if not ledger_failed:
                    scheduler.report(config, state='stopped', reason='operator_stopped')
                scheduler.close()

            if ledger:
                ledger.close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
