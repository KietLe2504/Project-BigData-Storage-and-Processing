"""Exercise actual M4 driver functions without requiring a second Spark install."""
import ast
from datetime import datetime, timezone
import math
from pathlib import Path
from types import SimpleNamespace as Row
import os
import pytest
from m5.stream_writer import normalize, write_full_aggregate
from m5.stream_distribution import departure_distribution


def load_m4():
    path = Path(os.environ.get('M4_SOURCE_PATH', str(Path(__file__).resolve().parents[2] / 'batch-layer/spark_jobs/m4_flight_status.py')))
    if not path.exists():
        pytest.skip('M4 source not mounted; set M4_SOURCE_PATH')
    source = ast.parse(path.read_text(encoding='utf-8'))
    names = {'utc_iso', '_utc_window_parts', 'latest_by_flight', 'make_record', 'write_full_window_with_revision'}
    nodes = [ast.ImportFrom(module='__future__', names=[ast.alias(name='annotations')], level=0)]
    for node in source.body:
        if isinstance(node, ast.FunctionDef) and node.name in names:
            nodes.append(node)
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.target.id == 'GROUPING_REQUIREMENTS':
            nodes.append(node)
    namespace = {'datetime': datetime, 'timezone': timezone, 'math': math, 'PIPELINE_ID': 'm4-contract-test',
                 'write_full_aggregate': write_full_aggregate, 'departure_distribution': departure_distribution}
    exec(compile(ast.fix_missing_locations(ast.Module(body=nodes, type_ignores=[])), str(path), 'exec'), namespace)
    return namespace


def sample(m4):
    time = datetime(2026, 11, 29, 10, 1)
    first = Row(flight_key='AA1', event_time=time, event_id='1', flight_status='active',
                departure_scheduled_valid=True, departure_delay=10.0)
    changed = Row(**{**first.__dict__, 'event_id': '2', 'departure_delay': 65.0})
    unknown = Row(**{**first.__dict__, 'flight_key': 'AA2', 'departure_delay': None})
    row = Row(observations=[first, changed, unknown], carrier='AA', origin=None, dest=None,
              scope='carrier', source='simulated', window=Row(start=time.replace(minute=0), end=time.replace(minute=5)))
    return m4['make_record'](row)


def test_actual_m4_metrics_accepted_by_m5():
    record = sample(load_m4())
    normalized = normalize(record['_identity'])
    assert normalized['flights'] == 2
    assert normalized['dep_n'] == 1
    assert normalized['on_time'] == 0
    assert normalized['delayed15'] == normalized['delayed60'] == 1
    assert normalized['sum_dep_delay'] == 65


@pytest.mark.integration
def test_actual_m4_sink_replay(db):
    m4 = load_m4()
    record = sample(m4)
    assert m4['write_full_window_with_revision'](db, record) == 'inserted'
    assert m4['write_full_window_with_revision'](db, record) == 'unchanged'
    assert db.stream_window_kpi.count_documents({}) == 1
