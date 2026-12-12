import pytest
from m5.stream_distribution import departure_distribution, validate_distribution
from m5.stream_writer import write_full_aggregate
from m5.stream_data import read_document
from test_web_api import observation, http  # noqa: F401


def test_exact_quartiles_zero_negative_and_bounded_tails():
    d = departure_distribution([-100,-5,0,10,20,300])
    assert (d['q1'],d['median'],d['q3']) == (-3.75,5,17.5)
    assert d['below_range'] == d['above_range'] == 1
    assert sum(r['n'] for r in d['bins']) == 4
    assert validate_distribution(d, {'dep_n':6}) == d
    assert departure_distribution([])['median'] is None
    with pytest.raises(ValueError):
        departure_distribution([float('nan')])


@pytest.mark.parametrize('change',[{'n':2},{'q1':999},{'below_range':-1},{'bin_width':10},{'bins':[{'bucket':0,'n':1},{'bucket':0,'n':1}]}])
def test_invalid_or_inconsistent_supplement_rejected(change):
    with pytest.raises(ValueError):
        validate_distribution({**departure_distribution([0,10,20]),**change},{'dep_n':3})


@pytest.mark.integration
def test_atomic_stats_revision_and_changed_distribution_with_same_kpis(db):
    record = observation(metrics={'flights':4,'dep_n':4,'on_time':2,'delayed15':2,'delayed60':0,'cancelled':0,'sum_dep_delay':40.})
    first = departure_distribution([0,0,20,20])
    second = departure_distribution([-10,0,15,25])  # Same count/positive sum/threshold KPIs; different quartiles.
    assert write_full_aggregate(db,record,distribution=first) == 'inserted'
    assert write_full_aggregate(db,record,distribution=first) == 'unchanged'
    assert write_full_aggregate(db,record,distribution=second) == 'updated'
    doc = db.stream_window_kpi.find_one({})
    assert doc['revision'] == 2
    assert read_document(doc)['departure_distribution']['q1'] == -2.5
    assert db.stream_window_kpi.count_documents({}) == 1
    with pytest.raises(ValueError):
        write_full_aggregate(db,record,distribution=departure_distribution([0]))
    assert db.stream_window_kpi.find_one({})['revision'] == 2


@pytest.mark.integration
def test_api_filters_and_partial_distribution_do_not_mix_scopes(http,db):
    a = observation(dimensions={'carrier':'AA'},metrics={'flights':2,'dep_n':2,'on_time':1,'delayed15':1,'delayed60':0,'sum_dep_delay':30.})
    write_full_aggregate(db,a,distribution=departure_distribution([0,30]))
    write_full_aggregate(db,{**a,'dimensions':{'carrier':'BB'}})
    params = dict(source='simulated',pipeline='web-test',scope='carrier')
    body = http.get('/api/v1/streaming/windows',params=params).json()
    assert body['data']['profile']['distribution']['complete'] is False
    assert body['data']['profile']['distribution']['bins'] == []
    body = http.get('/api/v1/streaming/windows',params={**params,'carrier':'AA'}).json()
    d = body['data']['profile']['distribution']
    assert d['complete'] and sum(r['n'] for r in d['bins']) == 2
    assert d['statistics'][0]['median'] == 15
    db.stream_window_kpi.update_one({'carrier':'AA'},{'$set':{'departure_distribution.n':999}})
    body = http.get('/api/v1/streaming/windows',params={**params,'carrier':'AA'}).json()
    assert body['data']['totals']['flights'] == 2  # Invalid supplement must not hide valid KPIs.
    assert body['data']['profile']['distribution']['complete'] is False
