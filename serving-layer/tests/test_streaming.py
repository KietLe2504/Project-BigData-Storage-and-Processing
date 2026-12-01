import hashlib
import pytest
from m5.contracts import canonical
from m5.stream_data import normalize_record, read_document, summarize_windows, fetch_windows
from m5.stream_writer import write_window, write_full_aggregate
from m5 import stream_charts


def event(**changes):
    r = {'pipeline_id': 'stream-test', 'source': 'simulated', 'revision': 1, 'dimensions': {},
         'window_start': '2026-11-29T23:55:00Z', 'window_end': '2026-11-30T00:00:00Z',
         'metrics': {'flights': 10, 'dep_n': 8, 'on_time': 5, 'delayed15': 3, 'delayed60': 1,
                     'cancelled': 1, 'diverted': 0, 'sum_dep_delay': 125.5}}
    r.update(changes)
    return r


def test_identity_midnight_and_legacy_read():
    row = normalize_record(event())
    identity = ['simulated', 'stream-test', '2026-11-29T23:55:00+00:00', '2026-11-30T00:00:00+00:00', {}]
    assert row['_id'] == hashlib.sha256(canonical(identity).encode()).hexdigest()
    assert row['window_end_utc'].date().isoformat() == '2026-11-30'
    assert read_document(row)['business_sha256'] == row['business_sha256']
    assert read_document(event())['ingested_at'] is None
    flat = {k: v for k, v in row.items() if k not in {'window_start_utc', 'window_end_utc', 'schema_version'}}
    assert read_document(flat)['window_end_utc'] == row['window_end_utc']
    equivalent = event(window_start='2026-11-30T06:55:00+07:00', window_end='2026-11-30T07:00:00+07:00')
    assert normalize_record(equivalent)['_id'] == row['_id']


@pytest.mark.parametrize('metrics', [
    {'flights': True}, {'flights': -1}, {'flights': 1, 'on_time': 2},
    {'flights': 1, 'sum_dep_delay': float('nan')}, {'flights': 1, 'sum_dep_delay': -1},
    {'flights': 2, 'delayed15': 0, 'delayed60': 1},
    {'flights': 2, 'dep_n': 2, 'on_time': 1, 'delayed15': 0}, {'flights': 1, 'made_up': 0},
])
def test_invalid_metrics(metrics):
    with pytest.raises(ValueError):
        normalize_record(event(metrics=metrics))


def test_population_and_missing_windows():
    row = normalize_record(event())
    totals = summarize_windows([row])
    assert totals['otp_departure'] == 5 / 8
    assert totals['avg_dep_delay_pos'] == 125.5 / 8
    with pytest.raises(ValueError):
        summarize_windows([row, normalize_record(event(dimensions={'carrier': 'AA'}))])
    unknown = normalize_record(event(metrics={'flights': 10, 'on_time': 5}))
    assert summarize_windows([unknown])['otp_departure'] is None
    later = normalize_record(event(window_start='2026-11-30T00:05:00Z', window_end='2026-11-30T00:10:00Z'))
    df = stream_charts.timeline([row, later])
    assert len(df) == 3 and df.flights.isna().sum() == 1
    volume = stream_charts.volume(df)
    assert volume.data[0].connectgaps is False
    assert len([trace for trace in volume.data if trace.type == 'bar']) == 2
    assert not any(trace.type == 'scatter' and trace.fill == 'tozeroy' for trace in volume.data)
    assert list(stream_charts.delay_donut(totals).data[0].values) == [5, 2, 1]


@pytest.mark.integration
def test_full_sink_replay_revision_legacy_and_indexes(db):
    assert write_full_aggregate(db, event()) == 'inserted'
    first = db.stream_window_kpi.find_one({})
    assert write_full_aggregate(db, event()) == 'unchanged'
    assert db.stream_window_kpi.find_one({})['ingested_at'] == first['ingested_at']
    changed = event(metrics={**event()['metrics'], 'flights': 11})
    assert write_full_aggregate(db, changed) == 'updated'
    assert db.stream_window_kpi.find_one({})['revision'] == 2
    assert write_full_aggregate(db, changed) == 'unchanged'
    assert write_window(db, event()) == 'stale_ignored'
    with pytest.raises(ValueError):
        write_window(db, event(revision=2))
    assert db.stream_window_kpi.count_documents({}) == 1
    assert {'stream_recent_v2', 'stream_scope_v2'} <= set(db.stream_window_kpi.index_information())
    latest = db.stream_window_kpi.find_one({})
    legacy = {k: v for k, v in latest.items() if k not in {'window_start_utc', 'window_end_utc', 'schema_version'}}
    db.stream_window_kpi.replace_one({'_id': latest['_id']}, legacy)
    assert write_full_aggregate(db, changed) == 'unchanged'
    assert db.stream_window_kpi.count_documents({}) == 1


@pytest.mark.integration
def test_query_cross_day_and_source_isolation(db):
    write_full_aggregate(db, event())
    write_full_aggregate(db, event(window_start='2026-11-30T00:05:00Z', window_end='2026-11-30T00:10:00Z'))
    write_full_aggregate(db, event(source='aviationstack'))
    rows, report = fetch_windows(db, 'simulated', 'stream-test')
    assert len(rows) == 2 and rows[-1]['date'] == '2026-11-30'
    assert not report['invalid']
    assert fetch_windows(db, 'simulated', 'stream-test', limit=1)[1]['truncated']


@pytest.mark.integration
def test_stream_ui_independent_of_history(db):
    from pathlib import Path
    import streamlit as st
    from streamlit.testing.v1 import AppTest
    for dims in ({}, {'carrier': 'AA'}, {'origin': 'JFK'}, {'dest': 'LAX'}, {'origin': 'JFK', 'dest': 'LAX'}):
        write_full_aggregate(db, event(dimensions=dims))
    st.cache_resource.clear()
    st.cache_data.clear()
    app = AppTest.from_file(str(Path(__file__).resolve().parents[1] / 'app.py'), default_timeout=30).run()
    app.sidebar.radio[0].set_value('Streaming').run()
    assert not app.exception
    assert len(app.metric) == 5 and app.metric[0].value == '10'
    assert app.get('plotly_chart') and app.dataframe
    app.selectbox(key='stream_scope_simulated_stream-test').set_value('carrier').run()
    assert not app.exception
    st.cache_resource.clear()
    st.cache_data.clear()


def test_bson_int64_roundtrip():
    from bson import BSON
    row = normalize_record(event(revision=2**31 + 1, metrics={'flights': 2**31 + 1}))
    stored = BSON(BSON.encode(row)).decode()
    assert read_document(stored)['business_sha256'] == row['business_sha256']
    assert read_document(stored)['revision'] == 2**31 + 1
