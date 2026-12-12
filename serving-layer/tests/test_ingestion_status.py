from datetime import datetime,timezone,timedelta
import json
from m5.ingestion_status import read_status


def test_polling_status_freshness_and_missing_file(tmp_path):
    path=tmp_path/'status.json';now=datetime(2026,11,29,10,tzinfo=timezone.utc)
    assert read_status(path,now) is None
    data={'source':'aviationstack','state':'waiting','updated_at':now.isoformat(),
          'next_poll_at':(now+timedelta(seconds=60)).isoformat(),'interval_seconds':60}
    path.write_text(json.dumps(data));assert not read_status(path,now)['overdue']
    assert read_status(path,now+timedelta(minutes=5))['overdue']
    data.update(state='stopped',next_poll_at=None)
    path.write_text(json.dumps(data));assert not read_status(path,now+timedelta(days=1))['overdue']
    path.write_text('invalid');assert read_status(path,now) is None


def test_daemon_heartbeat_does_not_use_a_twelve_hour_grace_period(tmp_path):
    path=tmp_path/'daemon.json';now=datetime(2026,11,30,10,tzinfo=timezone.utc)
    data={'source':'aviationstack','state':'waiting','runtime_mode':'daemon',
          'updated_at':now.isoformat(),'next_poll_at':(now+timedelta(hours=12)).isoformat(),
          'interval_seconds':43200}
    path.write_text(json.dumps(data))
    assert not read_status(path,now)['overdue']
    assert read_status(path,now+timedelta(seconds=91))['overdue']
    for state in ('paused','blocked','quota_wait'):
        path.write_text(json.dumps({**data,'state':state}))
        assert read_status(path,now)['state']==state
