"""Crash-durable request reservations and schedules for the background producer.

Counts are this project's attempts, not the provider's account-wide usage.
One transaction commits the attempt and next due time before HTTP is allowed.
"""
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3


class NotDue(RuntimeError):
    pass


class MonthlyLimit(RuntimeError):
    pass


def period(stamp):
    return datetime.fromtimestamp(stamp, timezone.utc).strftime('%Y-%m')


def next_month(stamp):
    current = datetime.fromtimestamp(stamp, timezone.utc)
    return current.replace(year=current.year + (current.month == 12),
                           month=current.month % 12 + 1, day=1,
                           hour=0, minute=0, second=0, microsecond=0).timestamp()


class DurableBudget:
    def __init__(self, path):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        marker = path.with_suffix('.initialized')
        if marker.exists() and not path.exists():
            raise RuntimeError('Ledger is missing from an initialized volume; restore it before collecting')
        self.db = sqlite3.connect(path, timeout=10, isolation_level=None)
        try:
            self.db.execute('PRAGMA synchronous=FULL')
            version = self.db.execute('PRAGMA user_version').fetchone()[0]
            if version not in (0, 1):
                raise RuntimeError('Unsupported ledger version')
            self.db.execute('CREATE TABLE IF NOT EXISTS usage (period TEXT PRIMARY KEY, used INTEGER NOT NULL CHECK(used>=0))')
            self.db.execute('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
            self.db.execute('PRAGMA user_version=1')
            marker.touch(exist_ok=True)
        except BaseException:
            self.db.close()
            raise

    @contextmanager
    def transaction(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK')
            raise

    def get(self, name, default=None):
        row = self.db.execute('SELECT value FROM settings WHERE name=?', (name,)).fetchone()
        return row[0] if row else default

    def put(self, name, value):
        self.db.execute('INSERT INTO settings VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value', (name, str(value)))

    def used(self, stamp):
        row = self.db.execute('SELECT used FROM usage WHERE period=?', (period(stamp),)).fetchone()
        return row[0] if row else 0

    def due(self):
        return float(self.get('next_poll_at', '0'))

    def reserve(self, limit, interval, stamp):
        if type(limit) is not int or limit < 1 or interval < 60:
            raise ValueError('A positive monthly budget and interval >=60s are required')
        with self.transaction():
            month = period(stamp)
            latest = self.db.execute('SELECT MAX(period) FROM usage').fetchone()[0]
            if latest and month < latest:
                raise RuntimeError('UTC clock moved into an earlier budget period')
            if self.used(stamp) >= limit:
                raise MonthlyLimit('Project monthly budget reached')
            if stamp < self.due():
                raise NotDue('Next collection is not due')
            self.db.execute('INSERT INTO usage VALUES (?,1) ON CONFLICT(period) DO UPDATE SET used=used+1', (month,))
            self.put('next_poll_at', stamp + interval)
            self.put('last_attempt_at', stamp)

    def defer(self, stamp):
        with self.transaction():
            self.put('next_poll_at', max(self.due(), stamp))

    def close(self):
        self.db.close()
