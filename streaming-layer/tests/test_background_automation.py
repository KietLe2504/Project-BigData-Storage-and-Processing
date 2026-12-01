import contextlib
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch

from automation_budget import DurableBudget, MonthlyLimit, NotDue, next_month
from automation_config import read_config
import background_producer as bg
import producer
import api_client
from api_client import ApiRequestError

STAMP = datetime(2026, 11, 30, 12, tzinfo=timezone.utc).timestamp()
CONFIG = {'enabled': True, 'interval_seconds': 60, 'monthly_request_limit': 3, 'resume_token': 0}


class BudgetTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name)/'ledger.sqlite3'
        self.ledger = DurableBudget(self.path)

    def tearDown(self):
        self.ledger.close()
        self.temp.cleanup()

    def test_reservation_survives_restart_and_prevents_early_retry(self):
        self.ledger.reserve(3, 43200, STAMP)
        self.ledger.close()
        self.ledger = DurableBudget(self.path)
        self.assertEqual(self.ledger.used(STAMP), 1)
        with self.assertRaises(NotDue):
            self.ledger.reserve(3, 43200, STAMP + 60)
        self.assertEqual(self.ledger.used(STAMP), 1)
        self.assertEqual(self.ledger.due(), STAMP + 43200)

    def test_monthly_cap_and_lowered_config_never_reset_usage(self):
        for step in range(3):
            self.ledger.reserve(3, 60, STAMP + step*60)
        with self.assertRaises(MonthlyLimit):
            self.ledger.reserve(3, 60, STAMP + 300)
        with self.assertRaises(MonthlyLimit):
            self.ledger.reserve(1, 60, STAMP + 600)
        self.assertEqual(self.ledger.used(STAMP), 3)

    def test_utc_month_rollover_keeps_old_counts_and_pending_schedule(self):
        late = datetime(2026, 12, 31, 23, 59, tzinfo=timezone.utc).timestamp()
        self.ledger.reserve(1, 43200, late)
        january = late + 120
        self.assertEqual(self.ledger.used(january), 0)
        with self.assertRaises(NotDue):
            self.ledger.reserve(1, 43200, january)
        self.ledger.reserve(1, 43200, late + 43200)
        self.assertEqual(self.ledger.used(late), 1)
        self.assertEqual(self.ledger.used(late+43200), 1)
        self.assertEqual(next_month(late), datetime(2027, 1, 1, tzinfo=timezone.utc).timestamp())

    def test_clock_rollback_cannot_reopen_an_old_month(self):
        self.ledger.reserve(3, 60, STAMP)
        with self.assertRaises(RuntimeError):
            self.ledger.reserve(3, 60, STAMP-31*86400)

    def test_second_ledger_connection_observes_the_committed_cap(self):
        second = DurableBudget(self.path)
        try:
            self.ledger.reserve(1, 60, STAMP)
            with self.assertRaises(MonthlyLimit):
                second.reserve(1, 60, STAMP+60)
            self.assertEqual(second.used(STAMP), 1)
        finally:
            second.close()

    def test_missing_or_corrupt_initialized_ledger_fails_closed(self):
        self.ledger.close()
        self.path.unlink()
        with self.assertRaises(RuntimeError):
            DurableBudget(self.path)
        self.path.write_text('not a sqlite database')
        with self.assertRaises(sqlite3.DatabaseError):
            DurableBudget(self.path)
        # tearDown can safely close an already closed connection.


class SchedulerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ledger = DurableBudget(self.root/'ledger.sqlite3')
        self.worker_ready_original = bg.worker_ready
        self.patches = [patch.object(bg, 'STATE', self.root),
                        patch.object(bg, 'STATUS', self.root/'producer_status.json'),
                        patch.object(producer, 'ROOT', self.root),
                        patch.object(producer, 'STATE_FILE', self.root/'producer_state.json'),
                        patch.object(bg.time, 'time', return_value=STAMP),
                        patch.object(bg, 'worker_ready', return_value=True)]
        for item in self.patches:
            item.start()
        self.kafka = Mock()
        self.factory = patch.object(producer, 'KafkaProducer', return_value=self.kafka)
        self.factory_mock = self.factory.start()
        self.scheduler = bg.Scheduler(self.ledger)

    def tearDown(self):
        self.scheduler.close()
        self.ledger.close()
        self.factory.stop()
        for item in reversed(self.patches):
            item.stop()
        self.temp.cleanup()

    def status(self):
        return json.loads((self.root/'producer_status.json').read_text())

    def result(self, *_args, budget, **_kwargs):
        budget.reserve()
        return {'published': 2, 'source': 'aviationstack'}

    def test_disabled_scheduler_never_connects_or_calls_source(self):
        with patch.object(producer, 'send_batch') as send:
            self.scheduler.tick({**CONFIG, 'enabled': False})
        send.assert_not_called()
        self.factory_mock.assert_not_called()
        self.assertEqual(self.status()['pause_reason'], 'disabled')
        self.assertEqual(self.ledger.used(STAMP), 0)

    def test_unready_m4_prevents_source_request(self):
        with patch.object(bg, 'worker_ready', return_value=False), patch.object(producer, 'send_batch') as send:
            self.scheduler.tick(CONFIG)
        send.assert_not_called()
        self.factory_mock.assert_not_called()
        self.assertEqual(self.status()['pause_reason'], 'm4_unavailable')

    def test_success_reserves_before_send_and_restart_waits_until_due(self):
        with patch.object(producer, 'send_batch', side_effect=self.result) as send:
            self.assertTrue(self.scheduler.tick(CONFIG))
            self.scheduler.close()
            self.scheduler = bg.Scheduler(self.ledger)
            self.scheduler.tick(CONFIG)
        self.assertEqual(send.call_count, 1)
        self.assertEqual(self.ledger.used(STAMP), 1)
        self.assertEqual(self.status()['state'], 'waiting')
        self.assertEqual(self.status()['budget_scope'], 'project_month_utc')

    def test_http_failure_is_charged_and_restart_does_not_retry_early(self):
        def fail(*args, budget, **kwargs):
            budget.reserve()
            raise ApiRequestError('Temporary provider response')
        with patch.object(producer, 'send_batch', side_effect=fail) as send:
            self.scheduler.tick(CONFIG)
            self.scheduler.close()
            self.scheduler = bg.Scheduler(self.ledger)
            self.scheduler.tick(CONFIG)
        self.assertEqual(send.call_count, 1)
        self.assertEqual(self.ledger.used(STAMP), 1)

    def test_fatal_error_remains_blocked_across_restart_until_explicit_resume(self):
        def fail(*args, budget, **kwargs):
            budget.reserve()
            raise ApiRequestError('AviationStack error (usage_limit_reached)', fatal=True)
        with patch.object(producer, 'send_batch', side_effect=fail) as send:
            self.scheduler.tick(CONFIG)
            self.scheduler.close()
            self.scheduler = bg.Scheduler(self.ledger)
            self.scheduler.tick(CONFIG)
        self.assertEqual(send.call_count, 1)
        self.assertEqual(self.status()['state'], 'blocked')
        with patch.object(bg.time, 'time', return_value=STAMP+61), patch.object(producer, 'send_batch', side_effect=self.result) as send:
            self.assertTrue(self.scheduler.tick({**CONFIG, 'resume_token': 1}))
        self.assertEqual(send.call_count, 1)
        self.assertEqual(self.ledger.used(STAMP), 2)

    def test_exhausted_project_month_does_not_fetch(self):
        self.ledger.reserve(1, 60, STAMP)
        with patch.object(producer, 'send_batch') as send:
            self.scheduler.tick({**CONFIG, 'monthly_request_limit': 1})
        send.assert_not_called()
        self.assertEqual(self.status()['state'], 'quota_wait')

    def test_quota_wait_reports_the_later_of_month_reset_and_existing_cooldown(self):
        late = datetime(2026, 11, 30, 23, 59, tzinfo=timezone.utc).timestamp()
        self.ledger.reserve(1, 43200, late)
        with patch.object(bg.time, 'time', return_value=late):
            self.scheduler.tick({**CONFIG, 'monthly_request_limit': 1})
        expected = datetime.fromtimestamp(late+43200, timezone.utc)
        actual = datetime.fromisoformat(self.status()['next_poll_at'].replace('Z', '+00:00'))
        self.assertEqual(actual, expected)

    @patch.dict('os.environ', {'AVIATIONSTACK_API_KEY': 'test-private-key'})
    def test_redirect_cannot_issue_unreserved_followup_http_requests(self):
        response = Mock(status_code=302)
        reservation = bg.Reservation(self.ledger, CONFIG)
        with patch.object(api_client.requests, 'get', return_value=response) as get:
            with self.assertRaises(ApiRequestError) as error:
                api_client.fetch_flights(before_request=reservation.reserve)
        self.assertTrue(error.exception.fatal)
        self.assertFalse(get.call_args.kwargs['allow_redirects'])
        self.assertEqual(get.call_count, 1)
        self.assertEqual(self.ledger.used(STAMP), 1)

    def test_manual_producer_cannot_overlap_a_resident_daemon(self):
        self.scheduler.report(CONFIG, state='paused', reason='disabled')
        (self.root/'state').mkdir()
        (self.root/'state'/'producer_status.json').write_text((self.root/'producer_status.json').read_text())
        with patch.object(producer, 'KafkaProducer') as kafka, contextlib.redirect_stdout(io.StringIO()):
            code = producer.main(['--mode', 'api', '--max-requests', '1'])
        self.assertEqual(code, 1)
        kafka.assert_not_called()

    def test_bad_config_is_rejected_instead_of_enabling_requests(self):
        file = self.root/'config.json'
        for content in ({'enabled': 'false'}, {'enabled': True}, {'interval_seconds': 1}, {'api_key': 'secret'}, {'monthly_request_limit': True}):
            file.write_text(json.dumps(content))
            with self.assertRaises(ValueError):
                read_config(file)

    def test_worker_readiness_requires_fresh_matching_pipeline_and_source(self):
        file = self.root/'worker.json'
        file.write_text(json.dumps({'state': 'ready', 'updated_at': bg.iso(STAMP),
                                    'pipeline_id': 'one', 'source': 'aviationstack'}))
        # Call the original function rather than the scheduler's readiness test double.
        original = self.worker_ready_original
        self.assertTrue(original(file, 'one', 'aviationstack', STAMP))
        self.assertFalse(original(file, 'two', 'aviationstack', STAMP))
        self.assertFalse(original(file, 'one', 'simulated', STAMP))
        self.assertFalse(original(file, 'one', 'aviationstack', STAMP+91))


if __name__ == '__main__':
    unittest.main()
