"""Command Center contracts; no MongoDB or provider network required."""
from unittest.mock import patch
import pytest
from api.service import rollup, airport_nodes
from api.stream_visualizations import enrich
from m5.stream_distribution import departure_distribution
from api.advanced_analytics import network_metrics, historical_supplement, holidays


def test_pagerank_conserves_probability_with_dangling_airports():
    result = network_metrics([dict(origin='A', dest='B', flights=100), dict(origin='A', dest='C', flights=1)])
    by_code = {r['code']: r for r in result}
    assert sum(r['pagerank'] for r in result) == pytest.approx(1)
    assert by_code['B']['pagerank'] > by_code['C']['pagerank'] > by_code['A']['pagerank']
    assert by_code['A']['degree'] == 2
    assert by_code['B']['out_degree'] == 0


def test_hhi_and_route_baselines_use_weights_and_own_airports():
    routes = [dict(origin='JFK', dest='LAX', flights=100, arr_n=90, sum_arr_delay=900),
              dict(origin='JFK', dest='BOS', flights=10, arr_n=10, sum_arr_delay=-100)]
    hierarchy = [dict(origin='JFK', carrier='AA', flights=75), dict(origin='JFK', carrier='B6', flights=25),
                 dict(origin='LAX', carrier='AA', flights=100)]
    result = historical_supplement(routes, hierarchy, [])
    hhi = {r['origin']: r['hhi'] for r in result['airport_concentration']}
    assert hhi == {'JFK': 6250, 'LAX': 10000}
    deviations = {r['dest']: r for r in result['route_deviation']}
    assert deviations['LAX']['baseline'] == 8
    assert deviations['LAX']['delta'] == 2
    assert deviations['BOS']['delta'] == -18
    from datetime import date
    assert holidays(2025)[date(2025, 11, 27)] == 'Thanksgiving'


def test_rollup_preserves_cause_minutes_and_recomputes_weighted_rates():
    rows = [dict(carrier='AA', flights=100, arr_n=80, on_time=60, delayed15=20,
                 cancelled=2, cause_weather=20., cause_carrier=30.),
            dict(carrier='AA', flights=10, arr_n=10, on_time=0, delayed15=10,
                 cancelled=0, cause_weather=5., cause_carrier=7.)]
    row = rollup(rows, ['carrier'])[0]
    assert row['cause_weather'] == 25
    assert row['cause_carrier'] == 37
    assert row['otp_operated'] == pytest.approx(60/90)
    assert row['cancel_rate'] == pytest.approx(2/110)
    assert row['cause_security'] is None
    # An unavailable cause in one group cannot silently become zero.
    del rows[0]['cause_weather']
    assert rollup(rows, ['carrier'])[0]['cause_weather'] is None


def test_airport_points_preserve_airport_count_and_unknowns_are_reported():
    rows = [dict(origin='JFK', flights=120, delayed15=20, dep_n=100),
            dict(origin='NO_COORDINATE', flights=7, delayed15=1, dep_n=5)]
    nodes, missing = airport_nodes(rows, 'origin')
    assert len(nodes) == 1
    assert nodes[0]['code'] == 'JFK'
    assert nodes[0]['flights'] == 120
    assert 'movements' not in nodes[0]
    assert nodes[0]['state'] == 'NY'
    assert missing == ['NO_COORDINATE']
    assert len(rows) == 2  # missing points remain available to tabular views


def observed(scope, **dims):
    return dict(scope=scope, carrier=dims.get('carrier','.'), origin=dims.get('origin','.'),
                dest=dims.get('dest','.'), flights=24,
                departure_distribution=departure_distribution([0.,15.,60.]*8))


def test_airport_distribution_scopes_are_separate_and_incomplete_groups_not_imputed():
    origin=observed('origin', origin='JFK')
    dest=observed('dest', dest='LAX')
    missing=dict(scope='origin', carrier='.', origin='ORD',dest='.',flights=10)
    profile={}
    enrich(profile,[origin],[],[origin,dest,missing])
    assert not profile['origin_distribution']['complete']
    assert profile['origin_distribution']['expected_groups'] == 2
    assert profile['origin_distribution']['bins'] == []
    d=profile['dest_distribution']
    assert d['complete'] and d['statistics'][0]['group'] == 'LAX'
    assert sum(r['n'] for r in d['bins']) == 24
    assert profile['distribution']['complete']


def test_destination_hierarchy_uses_destination_reference_not_origin():
    profile={}
    enrich(profile,[],[],[observed('carrier_dest',carrier='AA',dest='LAX')])
    assert profile['dest_hierarchy'] == [dict(carrier='AA',origin='LAX',flights=24,state='CA')]


def test_visualization_distribution_filters_and_supplement_are_snapshot_bound(monkeypatch):
    import api.visualizations as v
    read=[]
    run={'_id':'active-snapshot','manifest':{'coverage':{'months':['2025-01'],'total_flights':1}}}
    monkeypatch.setattr(v,'active_run',lambda db:run)
    monkeypatch.setattr(v,'monitoring',lambda *a:[])
    monkeypatch.setattr(v,'artifact',lambda *a:{})
    monkeypatch.setattr(v,'map_data',lambda *a:([],[],[]))
    def read_table(db,sid,table,filters):
        read.append((sid,table,filters))
        return [],False
    monkeypatch.setattr(v,'read_table',read_table)
    class Supplement:
        def find_one(self,query):
            assert query == {'_id':'active-snapshot','status':'ready'}
            return None
    class DB:
        route_carrier_state=Supplement()
    result=v.visualizations(DB(),2025,variable='dep',population='late')
    assert result.meta.snapshot_id == 'active-snapshot'
    boxes=[p for _,table,p in read if table.startswith('box_')]
    assert len(boxes)==2 and all(p.var=='dep' and p.population=='late' for p in boxes)
    assert all(sid=='active-snapshot' for sid,_,_ in read)
    # Hourly marginal has no year dimension; never apply the selected year filter.
    assert next(p for _,table,p in read if table=='kpi_hour_overall').years == ''
    assert result.data.profile['route_carriers'] == []


def test_streaming_severe_rate_uses_valid_departure_denominator():
    from api.service import stream_summary
    from m5.stream_data import normalize_record
    row=normalize_record(dict(source='simulated',pipeline_id='unit',revision=0,
        window_start='2026-11-30T00:00:00Z',window_end='2026-11-30T00:01:00Z',
        dimensions={},metrics=dict(flights=10,dep_n=8,on_time=5,delayed15=3,
                                  delayed60=1,cancelled=1,diverted=1,sum_dep_delay=100.)))
    assert stream_summary([row])['severe60_rate'] == 1/8
    assert stream_summary([row])['divert_rate'] == 1/10
    row.update(dep_n=0,on_time=0,delayed15=0,delayed60=0)
    assert stream_summary([row])['severe60_rate'] is None
