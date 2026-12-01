"""Bounded, snapshot-aware aggregates for the visualization design PDF."""
from collections import defaultdict, deque
from datetime import datetime, timezone
from functools import lru_cache
import json
from pathlib import Path
import time
from api.geography import airport_states
from api.advanced_analytics import historical_supplement
from api.models import Filters
from api.service import response, read_table, rollup, map_data, airport_nodes, ingestion
from m5.queries import active_run
from m5.directory import airport_profiles

ARTIFACT = Path(__file__).resolve().parents[1]/'assets/visualization_metrics.json'
_samples = {}

@lru_cache(maxsize=2)
def artifact(mtime):
    return json.loads(ARTIFACT.read_text(encoding='utf-8')) if mtime else {}

def monitoring(db, snapshot):
    """Only allowlisted metrics leave MongoDB; keep at most 120 in-memory samples."""
    samples = _samples.setdefault(db.name, deque(maxlen=120))
    stamp = time.time()
    if not samples or stamp-samples[-1]['epoch'] >= 10:
        stat = db.command('dbStats')
        server = db.client.admin.command('serverStatus')
        counter = sum(server.get('opcounters', {}).values())
        before = samples[-1] if samples else None
        rate = ((counter-before['counter'])/(stamp-before['epoch'])
                if before and counter >= before['counter'] else None)
        samples.append({'epoch':stamp,'counter':counter,'period':datetime.fromtimestamp(stamp,timezone.utc).isoformat(),
                        'ops_per_second':rate,'storage_bytes':stat.get('storageSize'),'data_bytes':stat.get('dataSize')})
    return [{k:v for k,v in s.items() if k not in ('counter','epoch')} for s in samples]

def visualizations(db, year=None, airport='', variable='arr', population='all'):
    run = active_run(db)
    if not run:
        return response(warnings=['No M2 snapshot has been published.'])
    periods = run['manifest']['coverage']['months']
    years = sorted({int(s[:4]) for s in periods})
    complete = [y for y in years if len([s for s in periods if int(s[:4]) == y]) == 12]
    year = year or (complete[-1] if complete else years[-1])
    if year not in years:
        raise ValueError('Year is outside the snapshot coverage')
    p = Filters(years=str(year), var=variable, population=population)
    sid = run['_id']
    tables = {}
    truncated = False
    for name in ('kpi_month_carrier','kpi_month_origin','kpi_year_route','kpi_day_overall','kpi_year_carrier_origin','box_year_carrier','box_month_overall'):
        tables[name], limit = read_table(db,sid,name,p)
        truncated |= limit
    carriers = rollup(tables['kpi_month_carrier'], ['carrier'])
    airports = rollup(tables['kpi_month_origin'], ['origin'])
    for row in airports:
        row['destinations'] = len({r['dest'] for r in tables['kpi_year_route'] if r['origin'] == row['origin']})
    states = airport_states()
    for row in airports:
        row['state'] = states.get(row['origin'], 'Other')
        row['delay_coverage_rate'] = row['arr_n']/row['flights'] if row.get('arr_n') is not None and row.get('flights') else None
    routes = tables['kpi_year_route']
    if airport:
        routes = [r for r in routes if r['origin'] == airport or r['dest'] == airport]
    edges,nodes,warnings = map_data(routes, 150)
    hierarchy = [{**r,'state':states.get(r['origin'],'Other')} for r in tables['kpi_year_carrier_origin']]
    months, capped = read_table(db, sid, 'kpi_month_overall', Filters())
    truncated |= capped
    carrier_months, capped = read_table(db, sid, 'kpi_month_carrier', Filters())
    truncated |= capped
    hours, capped = read_table(db, sid, 'kpi_hour_overall', Filters())
    truncated |= capped
    supplement = db.route_carrier_state.find_one({'_id': sid, 'status': 'ready'})
    route_carriers = []
    if supplement:
        route_carriers = list(db.route_carrier_counts.find(
            {'snapshot_id': sid, 'data_version': supplement['data_version'], 'year': year},
            {'_id': 0, 'snapshot_id': 0, 'data_version': 0}).limit(50001))
        truncated |= len(route_carriers) > 50000
        route_carriers = route_carriers[:50000]
    hist = artifact(ARTIFACT.stat().st_mtime_ns if ARTIFACT.exists() else 0)
    matching = hist.get('snapshot_id') == sid and sum(r['clean'] for r in hist.get('quality',[])) == run['manifest']['coverage']['total_flights']
    profile = {'calendar':[{**r,**rollup([r],[])[0]} for r in tables['kpi_day_overall']], 'hierarchy':hierarchy, 'boxes':tables['box_year_carrier'],
               'monthly': months, 'carrier_monthly_all': carrier_months, 'airport_monthly': tables['kpi_month_origin'],
               'coverage': hist.get('coverage', []) if matching else [],
               'arrivals': rollup(tables['kpi_year_route'], ['dest']),
               'monthly_boxes': tables['box_month_overall'], 'hourly': hours,
               'route_carriers': route_carriers,
               'histogram':[r for r in hist.get('histogram',[]) if r['year']==year] if matching else [],
               'quality':[r for r in hist.get('quality',[]) if r['year']==year] if matching else [],
               'quality_all':hist.get('quality',[]) if matching else [],
               'raw':[r for r in hist.get('raw',[]) if r['year']==year] if matching else [],
               'storage':hist.get('storage',[]) if matching else [],
               'hdfs':hist.get('hdfs',{}) if matching else {},
               'monitoring':monitoring(db,sid)}
    profile['origin_nodes'], missing = airport_nodes(airports, 'origin')
    profile.update(historical_supplement(tables['kpi_year_route'], hierarchy, profile['calendar']))
    profile['airport_catalog'] = [{**r, 'state': states.get(r['code'], 'Unknown')}
                                  for r in airport_profiles().to_dict('records')
                                  if r['code'] in {a['origin'] for a in airports}]
    advanced = hist.get('flight_analytics', {}) if matching else {}
    profile['flight_analytics'] = {key: [dict(r) for r in rows if r.get('year') == year]
                                   for key, rows in advanced.items() if isinstance(rows, list)}
    for row in profile['flight_analytics'].get('flights', []):
        for key in ('scheduled_departure_utc', 'scheduled_arrival_utc', 'departure_utc', 'arrival_utc'):
            if row.get(key) and not row[key].endswith('Z'):
                row[key] = row[key].replace(' ', 'T') + 'Z'
    if missing:
        warnings.append(f"Missing origin coordinates: {', '.join(missing)}; retained in rankings.")
    details = {'year':year,'airport':airport,'artifact_available':matching,
               'profiled_at':hist.get('created_at') if matching else None,
               'histogram_bin_minutes':hist.get('bin_width_minutes') if matching else None,
               'count_basis':'Historical BTS flights, single selected year; maps show at most 150 routes.',
               'observed_months':[s for s in periods if int(s[:4])==year]}
    if len(details['observed_months']) != 12:
        warnings.append('The selected year has fewer than 12 months; only covered months are displayed.')
    if not matching:
        warnings.append('No profiling supplement matches the snapshot; histogram/violin/quality/storage await source data.')
    return response({'series':airports,'share':carriers,'yearly':tables['kpi_month_carrier'],
                     'comparison':sorted(routes,key=lambda r:r['flights'],reverse=True)[:150],
                     'map_edges':edges,'map_nodes':nodes,'profile':profile,'details':details,
                     'options':{'years':[str(y) for y in years], 'airport':sorted({r['origin'] for r in airports})},
                     'ingestion':ingestion()}, snapshot_id=sid,truncated=truncated,warnings=warnings)
