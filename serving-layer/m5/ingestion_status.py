"""Read local M3 telemetry; it describes polling, not aircraft state freshness."""
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path


def read_status(path=None, now=None):
    value = path or os.environ.get('M5_INGESTION_STATUS_PATH')
    if not value:
        return None
    try:
        data = json.loads(Path(value).read_text(encoding='utf-8-sig'))
        if data.get('source') not in ('aviationstack', 'simulated') or data.get('state') not in ('starting', 'polling', 'waiting', 'stopped', 'paused', 'quota_wait', 'blocked'):
            return None
        updated = datetime.fromisoformat(data['updated_at'].replace('Z', '+00:00'))
        if updated.tzinfo is None:
            return None
        current = now or datetime.now(timezone.utc)
        deadline = data.get('next_poll_at')
        deadline = datetime.fromisoformat(deadline.replace('Z', '+00:00')) if deadline else updated
        if deadline.tzinfo is None:
            return None
        grace = timedelta(seconds=max(90, int(data.get('interval_seconds', 60)) // 2))
        if data.get('runtime_mode') == 'daemon':
            deadline, grace = updated, timedelta(seconds=90)
        data['overdue'] = data['state'] != 'stopped' and current > deadline + grace
        data['updated_at_utc'] = updated.astimezone(timezone.utc)
        return data
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None
