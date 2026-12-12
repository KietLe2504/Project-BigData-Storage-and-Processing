"""HTTP integration uses only random aero_m5_test_* fixture databases."""
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import app, database
from m5.batch_writer import load_snapshot
from m5.queries import active_run
from m5.stream_writer import write_full_aggregate

pytestmark = pytest.mark.integration


@pytest.fixture
def http(db):
    app.dependency_overrides[database] = lambda: db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def observation(**changes):
    row = {'source': 'simulated', 'pipeline_id': 'web-test', 'revision': 0, 'dimensions': {},
           'window_start': '2026-11-29T23:55:00Z', 'window_end': '2026-11-30T00:00:00Z',
           'metrics': {'flights': 10, 'dep_n': 8, 'on_time': 5, 'delayed15': 3,
                       'delayed60': 1, 'cancelled': 1, 'sum_dep_delay': 125.5}}
    row.update(changes)
    return row


def test_empty_history_does_not_hide_stream_and_health(http, db):
    assert http.get('/api/v1/health').status_code == 200
    assert http.get('/api/v1/ready').status_code == 200
    assert http.get('/api/v1/historical/overview').json()['meta']['snapshot_id'] is None
    write_full_aggregate(db, observation())
    result = http.get('/api/v1/streaming/windows', params={'source': 'simulated', 'pipeline': 'web-test'}).json()
    assert result['data']['totals']['flights'] == 10
    assert result['data']['totals']['otp_departure'] == 5/8


@pytest.mark.parametrize('view,params', [
    ('overview', {}), ('time', {}), ('time', {'grain': 'monthly'}), ('time', {'grain': 'calendar'}),
    ('time', {'grain': 'hourly'}), ('airlines', {}), ('airports', {}), ('routes', {'years': '2022'}),
    ('directory', {'kind': 'carriers'}), ('directory', {'kind': 'airports'}),
    ('distributions', {}), ('status', {}),
])
def test_published_history_pages(http, db, snapshot_factory, view, params):
    load_snapshot(db, snapshot_factory())
    result = http.get('/api/v1/historical/' + view, params=params)
    assert result.status_code == 200, result.text
    body = result.json()
    assert body['meta']['snapshot_id'] == active_run(db)['_id']
    assert body['data']['rows']
    assert 'NaN' not in result.text and 'Infinity' not in result.text


def test_weighted_rates_and_zero_denominator(http, db, snapshot_factory):
    load_snapshot(db, snapshot_factory())
    row = db.kpi_month_carrier.find_one({})
    row.pop('_id')
    db.kpi_month_carrier.insert_one({**row, 'month': 2, 'flights': 1000, 'arr_n': 900, 'on_time': 450,
                                    'delayed15': 450, 'sum_arr_delay': 9000.})
    body = http.get('/api/v1/historical/airlines').json()
    assert body['data']['totals']['otp_operated'] == 520/990
    assert body['data']['totals']['avg_arr_delay_net'] == 9100/990
    db.kpi_month_overall.update_many({}, {'$set': {'arr_n': 0, 'on_time': 0, 'sum_arr_delay': float('nan')}})
    body = http.get('/api/v1/historical/overview').json()
    assert body['data']['totals']['otp_operated'] is None
    assert body['data']['totals']['avg_arr_delay_net'] is None


def test_filters_csv_search_and_sort_are_bounded(http, db, snapshot_factory):
    load_snapshot(db, snapshot_factory())
    result = http.get('/api/v1/historical/overview', params={'page_size': 2, 'sort': 'year', 'order': 'asc'})
    assert len(result.json()['data']['rows']) == 2
    assert result.json()['meta']['count'] == 51
    csv = http.get('/api/v1/export/historical/overview', params={'years': '2022', 'months': '1,2', 'page_size': 1})
    assert csv.headers['x-aero-rows'] == '2'
    assert len(csv.text.strip().splitlines()) == 3
    assert http.get('/api/v1/historical/overview', params={'q': 'NO_MATCH'}).json()['meta']['count'] == 0
    for params in [{'carrier': 'AA'}, {'page_size': 1001}, {'collection': 'secrets'}, {'months': '13'}, {'sort': '$where'}]:
        assert http.get('/api/v1/historical/overview', params=params).status_code == 422
    assert http.get('/api/v1/historical/time', params={'grain': 'hourly', 'years': '2022'}).status_code == 422


def test_stream_isolation_midnight_gaps_and_revisions(http, db):
    write_full_aggregate(db, observation())
    write_full_aggregate(db, observation(dimensions={'carrier': 'AA'}))
    write_full_aggregate(db, observation(pipeline_id='other', metrics={'flights': 900}))
    write_full_aggregate(db, observation(source='aviationstack', metrics={'flights': 1000}))
    write_full_aggregate(db, observation(window_start='2026-11-30T00:05:00Z', window_end='2026-11-30T00:10:00Z'))
    params = {'source': 'simulated', 'pipeline': 'web-test', 'hours': 0}
    body = http.get('/api/v1/streaming/windows', params=params).json()
    assert body['data']['totals']['flights'] == 10
    assert len(body['data']['series']) == 3
    assert body['data']['series'][1]['flights'] is None
    assert body['meta']['window_start'] == '2026-11-30T00:05:00Z'
    old = {**params, 'window': '2026-11-29T23:55:00Z'}
    before = http.get('/api/v1/streaming/windows', params=old).json()
    assert before['meta']['window_end'] == '2026-11-30T00:00:00Z'
    write_full_aggregate(db, observation(metrics={**observation()['metrics'], 'flights': 11}))
    after = http.get('/api/v1/streaming/windows', params=old).json()
    assert after['data']['totals']['flights'] == 11
    assert len(after['data']['windows']) == len(before['data']['windows'])
    assert next(r for r in after['data']['rows'] if r['window_start_utc'].startswith('2026-11-29'))['revision'] == 2
    assert http.get('/api/v1/streaming/windows', params={**params, 'carrier': 'AA'}).status_code == 422
    assert http.get('/api/v1/streaming/windows', params={**params, 'window': '2026-11-29T23:55:00'}).status_code == 422


def test_truncated_read_is_reported(http, db):
    write_full_aggregate(db, observation())
    write_full_aggregate(db, observation(dimensions={'carrier': 'AA'}))
    body = http.get('/api/v1/streaming/windows', params={'source': 'simulated', 'pipeline': 'web-test', 'limit': 1}).json()
    assert body['meta']['truncated'] is True
    assert body['meta']['warnings']


def test_status_allowlist_never_exposes_key_or_raw_error(http, monkeypatch, tmp_path):
    file = tmp_path/'status.json'
    base = {'source': 'aviationstack', 'state': 'stopped', 'updated_at': '2026-11-29T00:00:00Z',
            'interval_seconds': 60, 'target_pipeline': 'test', 'requests_used': 15, 'session_request_budget': 15,
            'api_key': 'SECRET-KEY-SHOULD-NOT-LEAK', 'last_error': 'SECRET-KEY-SHOULD-NOT-LEAK',
            'connection_uri': 'SECRET-KEY-SHOULD-NOT-LEAK'}
    file.write_text(json.dumps(base))
    monkeypatch.setenv('M5_INGESTION_STATUS_PATH', str(file))
    result = http.get('/api/v1/streaming/status')
    assert 'SECRET-KEY' not in result.text
    assert result.json()['data']['ingestion']['state'] == 'stopped'
    assert result.json()['data']['ingestion']['has_error'] is True
    file.write_text(json.dumps({**base, 'state': 'waiting'}))
    assert http.get('/api/v1/streaming/status').json()['data']['ingestion']['overdue'] is True
    file.unlink()
    assert http.get('/api/v1/streaming/status').json()['data']['ingestion']['state'] == 'unknown'


def test_missing_supplement_and_literal_directory_search(http, db, snapshot_factory):
    load_snapshot(db, snapshot_factory())
    body = http.get('/api/v1/historical/directory', params={'kind': 'airports', 'code': 'JFK', 'peer': 'LAX'}).json()
    assert body['data']['details']['supplement_available'] is False
    assert body['data']['details']['pair_totals']['flights'] == 100
    body = http.get('/api/v1/historical/directory', params={'q': 'NO_MATCH'}).json()
    assert body['meta']['count'] == 0 and not body['data']['profile']


def test_stream_explorer_profiles_and_dimension_rates_are_grain_safe(http, db):
    write_full_aggregate(db, observation())
    older = observation(window_start='2026-11-29T23:45:00Z', window_end='2026-11-29T23:50:00Z',
                        metrics={'flights': 30})
    write_full_aggregate(db, older)
    write_full_aggregate(db, observation(dimensions={'carrier': 'AA'}))
    write_full_aggregate(db, observation(dimensions={'carrier': 'AA', 'origin': 'JFK'}))
    # Route metrics may omit arr_n/sum_arr_delay; derived None values must not be summed again.
    write_full_aggregate(db, observation(dimensions={'origin': 'JFK', 'dest': 'LAX'}))
    write_full_aggregate(db, observation(pipeline_id='elsewhere', metrics={'flights': 9000}))
    params = {'source': 'simulated', 'pipeline': 'web-test', 'hours': 0, 'page_size': 1}
    body = http.get('/api/v1/streaming/windows', params=params).json()['data']
    assert len(body['rows']) == 1
    assert len(body['series']) == 3  # A missing window is excluded from observation means.
    assert body['profile']['hourly'] == [{'period': '23:00', 'windows': 2, 'mean_flights': 20.,
                                          'min_flights': 10, 'max_flights': 30}]
    assert body['profile']['daily'][0]['windows'] == 2
    assert body['totals']['flights'] == 10
    rank = body['rankings']['carrier'][0]
    assert rank['otp_departure'] == 5/8
    assert rank['delay15_rate'] == 3/8
    assert rank['cancel_rate'] == 1/10
    assert rank['delay_coverage_rate'] == 8/10
    assert len(body['rankings']['carrier_origin']) == 1
    assert body['comparison'][0]['arr_n'] is None
    assert body['map_edges'][0]['flights'] == 10
    assert body['series'][0]['delay_coverage_rate'] is None
    assert body['series'][0]['cancel_rate'] is None
    write_full_aggregate(db, {**older, 'metrics': {'flights': 50}})
    revised = http.get('/api/v1/streaming/windows', params=params).json()['data']
    assert revised['profile']['hourly'][0]['windows'] == 2
    assert revised['profile']['hourly'][0]['mean_flights'] == 30.
    filtered = http.get('/api/v1/streaming/windows', params={**params, 'scope': 'carrier', 'carrier': 'ZZ'}).json()['data']
    assert not filtered['profile'] and not filtered['series']


def test_pdf_visualizations_snapshot_state_and_monitoring(http, db, snapshot_factory):
    load_snapshot(db, snapshot_factory())
    body = http.get('/api/v1/visualizations', params={'year':2022}).json()
    assert body['meta']['snapshot_id'] == active_run(db)['_id']
    assert body['data']['details']['year'] == 2022
    assert body['data']['map_edges'][0]['origin_state'] == 'NY'
    assert body['data']['map_edges'][0]['dest_state'] == 'CA'
    assert {r['state'] for r in body['data']['map_nodes']} == {'NY','CA'}
    assert body['data']['profile']['calendar'][0]['cancel_rate'] == 10/100
    # The real profiling file must not bind to a random test snapshot.
    assert body['data']['details']['artifact_available'] is False
    assert not body['data']['profile']['histogram']
    assert http.get('/api/v1/visualizations',params={'year':2022,'airport':'ZZZ'}).json()['data']['comparison'] == []
    assert http.get('/api/v1/visualizations',params={'year':1999}).status_code == 422
    result = http.get('/api/v1/visualizations/monitoring')
    assert result.status_code == 200
    row = result.json()['data']['profile']['monitoring'][-1]
    assert set(row) == {'period','ops_per_second','storage_bytes','data_bytes'}


def test_visualization_supplement_requires_matching_snapshot(http, db, snapshot_factory, tmp_path, monkeypatch):
    import api.visualizations as viz
    load_snapshot(db, snapshot_factory())
    run=active_run(db)
    file=tmp_path/'viz.json'
    payload={'snapshot_id':run['_id'],'quality':[{'year':2022,'clean':5100}],
             'histogram':[{'year':2022,'var':'arr','carrier':'AA','bucket':0,'n':5100}],
             'raw':[{'year':2022,'raw':5200,'valid_required':5150}],
             'storage':[{'year':2022,'csv_bytes':10000,'parquet_bytes':1000}],
             'hdfs':{'capacity':100,'used':10},'bin_width_minutes':5}
    file.write_text(json.dumps(payload))
    monkeypatch.setattr(viz,'ARTIFACT',file)
    viz.artifact.cache_clear()
    body=http.get('/api/v1/visualizations',params={'year':2022}).json()['data']
    assert body['details']['artifact_available'] is True
    assert body['profile']['histogram'][0]['n'] == 5100
    file.write_text(json.dumps({**payload,'snapshot_id':'another-snapshot'}))
    viz.artifact.cache_clear()
    assert http.get('/api/v1/visualizations',params={'year':2022}).json()['data']['profile']['histogram'] == []
    viz.artifact.cache_clear()


def test_daemon_ingestion_fields_are_allowlisted(http, monkeypatch, tmp_path):
    status=tmp_path/'daemon.json'
    status.write_text(json.dumps({'source':'aviationstack','state':'quota_wait','runtime_mode':'daemon',
        'updated_at':'2026-11-30T00:00:00Z','interval_seconds':43200,'budget_period':'2026-11',
        'requests_used':60,'session_request_budget':60,'pause_reason':'monthly_budget',
        'api_key':'DO-NOT-EXPOSE-THIS','connection_uri':'DO-NOT-EXPOSE-THIS'}))
    monkeypatch.setenv('M5_INGESTION_STATUS_PATH',str(status))
    body=http.get('/api/v1/streaming/status')
    assert 'DO-NOT-EXPOSE-THIS' not in body.text
    info=body.json()['data']['ingestion']
    assert info['runtime_mode']=='daemon' and info['budget_scope']=='project_month_utc'
    assert info['budget_period']=='2026-11' and info['pause_reason']=='monthly_budget'
