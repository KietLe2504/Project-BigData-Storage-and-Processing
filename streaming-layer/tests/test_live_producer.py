import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch, Mock
import requests
import api_client
import producer
from producer_runtime import RequestBudget, producer_lock


class FakeProducer:
    def __init__(self): self.sent = []; self.closed = False
    def send(self, topic, *, key, value):
        self.sent.append(value)
        return SimpleNamespace(get=lambda timeout: SimpleNamespace(partition=0, offset=len(self.sent)))
    def flush(self, timeout): pass
    def close(self, timeout): self.closed = True


class LiveProducerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.root_patch = patch.object(producer, 'ROOT', self.root); self.root_patch.start()
        self.state_patch = patch.object(producer, 'STATE_FILE', self.root/'state'/'producer_state.json'); self.state_patch.start()
        self.raw = producer.mock_flights()[0]
    def tearDown(self):
        self.state_patch.stop(); self.root_patch.stop(); self.temp.cleanup()

    def test_changes_skip_but_snapshots_publish_each_real_fetch(self):
        fake, state = FakeProducer(), {}
        with patch.object(producer, 'fetch_flights', return_value=([self.raw], {'total': 1})) as fetch:
            first = producer.send_batch('api', fake, state)
            second = producer.send_batch('api', fake, state)
            third = producer.send_batch('api', fake, state, publish_mode='snapshots')
        self.assertEqual(fetch.call_count, 3)
        self.assertEqual([first['published'],second['published'],third['published']], [1,0,1])
        self.assertEqual(third['changed'], 0)
        self.assertFalse(fake.sent[-1]['state_changed'])
        self.assertEqual(fake.sent[-1]['source'], 'aviationstack')
        self.assertNotEqual(fake.sent[0]['event_id'],fake.sent[-1]['event_id'])

    def test_duplicate_rows_do_not_duplicate_flights_in_one_poll(self):
        with patch.object(producer, 'fetch_flights', return_value=([self.raw,self.raw], {})):
            result = producer.send_batch('api', FakeProducer(), {}, publish_mode='snapshots')
        self.assertEqual((result['published'], result['duplicates']), (1,1))

    def test_budget_and_poll_caps_stop_without_extra_fetch(self):
        fake = FakeProducer()
        def batch(mode, p, state, *, max_pages, budget, **kw):
            for _ in range(max_pages): budget.reserve()
            return {'published':1}
        with patch.object(producer, 'KafkaProducer', return_value=fake), patch.object(producer, 'send_batch', side_effect=batch) as call, patch.object(producer.time, 'sleep'):
            code=producer.main(['--mode','api','--loop','--max-requests','3','--max-pages','2','--interval-seconds','60'])
        status=json.loads((self.root/'state/producer_status.json').read_text())
        self.assertEqual(code,0)
        self.assertEqual(call.call_count,2)
        self.assertEqual([c.kwargs['max_pages'] for c in call.call_args_list],[2,1])
        self.assertEqual(status['requests_used'],3)
        self.assertEqual(status['stop_reason'],'session_request_budget_exhausted')
        self.assertTrue(fake.closed)

    def test_fatal_quota_error_stops_loop_after_one_attempt(self):
        fake=FakeProducer()
        def fail(*args, budget, **kwargs):
            budget.reserve(); raise api_client.ApiRequestError('quota exhausted',fatal=True)
        with patch.object(producer,'KafkaProducer',return_value=fake), patch.object(producer,'send_batch',side_effect=fail) as call:
            code=producer.main(['--mode','api','--loop','--max-requests','15'])
        self.assertEqual(code,1);self.assertEqual(call.call_count,1)
        status=json.loads((self.root/'state/producer_status.json').read_text())
        self.assertEqual(status['state'],'stopped');self.assertEqual(status['requests_used'],1)

    def test_max_polls_and_operator_interrupt(self):
        fake=FakeProducer()
        with patch.object(producer,'KafkaProducer',return_value=fake), patch.object(producer,'send_batch',return_value={}) as call, patch.object(producer.time,'sleep'):
            producer.main(['--mode','mock','--loop','--max-polls','2'])
        self.assertEqual(call.call_count,2)
        with patch.object(producer,'KafkaProducer',return_value=fake), patch.object(producer,'send_batch',return_value={}), patch.object(producer.time,'sleep',side_effect=KeyboardInterrupt):
            producer.main(['--mode','mock','--loop'])
        self.assertEqual(json.loads((self.root/'state/producer_status.json').read_text())['stop_reason'],'operator_stopped')

    def test_loop_requires_budget_and_plan_has_no_side_effects(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            producer.parse_args(['--mode','api','--loop'])
        with patch.object(producer,'KafkaProducer') as kafka, patch.object(producer,'fetch_flights') as fetch, contextlib.redirect_stdout(io.StringIO()):
            producer.main(['--mode','api','--loop','--max-requests','15','--plan'])
        kafka.assert_not_called();fetch.assert_not_called()
        self.assertFalse((self.root/'state').exists())

    def test_lock_prevents_concurrent_producers_and_releases(self):
        path=self.root/'producer.lock'
        with producer_lock(path):
            with self.assertRaises(RuntimeError):
                with producer_lock(path): pass
        with producer_lock(path): pass


class ApiPaginationTests(unittest.TestCase):
    def response(self,data,status=200):
        r=Mock(status_code=status);r.json.return_value=data
        if status>=400:r.raise_for_status.side_effect=requests.HTTPError('secret-access-key-should-never-leak')
        return r
    @patch.dict('os.environ',{'AVIATIONSTACK_API_KEY':'test-private-key','AVIATIONSTACK_LIMIT':'2'})
    def test_each_page_reserves_one_request(self):
        budget=RequestBudget(2)
        responses=[self.response({'data':[{'a':1},{'a':2}],'pagination':{'total':4}}),self.response({'data':[{'a':3},{'a':4}],'pagination':{'total':4}})]
        with patch.object(api_client.requests,'get',side_effect=responses) as call:
            rows,meta=api_client.fetch_flights(max_pages=5,before_request=budget.reserve)
        self.assertEqual(len(rows),4);self.assertEqual(budget.used,2)
        self.assertEqual([c.kwargs['params']['offset'] for c in call.call_args_list],[0,2])
        self.assertFalse(meta['partial'])
    @patch.dict('os.environ',{'AVIATIONSTACK_API_KEY':'test-private-key'})
    def test_http_quota_stops_and_does_not_leak_secret(self):
        budget=RequestBudget(1)
        with patch.object(api_client.requests,'get',return_value=self.response({},429)) as call:
            with self.assertRaises(api_client.ApiRequestError) as error:
                api_client.fetch_flights(before_request=budget.reserve)
        self.assertTrue(error.exception.fatal);self.assertNotIn('secret-access-key',str(error.exception))
        self.assertEqual(call.call_count,1);self.assertEqual(budget.used,1)
    @patch.dict('os.environ',{'AVIATIONSTACK_API_KEY':'test-private-key'})
    def test_budget_exhaustion_prevents_network_call(self):
        budget=RequestBudget(1);budget.reserve()
        with patch.object(api_client.requests,'get') as call:
            with self.assertRaises(RuntimeError):api_client.fetch_flights(before_request=budget.reserve)
        call.assert_not_called()

if __name__=='__main__':unittest.main()
