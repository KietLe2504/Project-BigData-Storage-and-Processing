"""Presentation-neutral read services. No Spark, producer, writes or Streamlit."""
from datetime import datetime, timedelta, timezone
import math
from collections import defaultdict

import pandas as pd

from api.models import Dataset, Envelope, Filters, Ingestion, Meta, StreamFilters
from api.geography import airport_states
from api.stream_visualizations import enrich
from m5.contracts import BOX_KEYS
from m5.directory import airline_reference, airport_profiles, airports, carriers, search
from m5.ingestion_status import read_status
from m5.metrics import summarize
from m5.queries import COLLECTIONS, active_run
from m5.route_carriers import carrier_destinations, pair_carriers
from m5.route_map import locate_routes, airport_reference
from m5.stream_data import SCOPES, fetch_windows, stream_catalog, summarize_windows, timestamp

MAX_READ = 50000
HISTORY = {'overview': 'kpi_month_overall', 'airlines': 'kpi_month_carrier',
           'airports': 'kpi_month_origin', 'routes': 'kpi_year_route'}
TIME = {'daily': 'kpi_day_overall', 'monthly': 'kpi_month_of_year_overall',
        'calendar': 'kpi_calendar_day_overall', 'hourly': 'kpi_hour_overall'}


def clean(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')
    if isinstance(value, dict):
        return {str(k): clean(v) for k, v in value.items() if k not in ('_id', 'business_sha256', 'payload_sha256', 'dimensions_key')}
    if isinstance(value, (list, tuple)):
        return [clean(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if hasattr(value, 'item'):
        return clean(value.item())
    return value


def records(df):
    return clean(df.to_dict('records'))


def now():
    return clean(datetime.now(timezone.utc))


def ingestion():
    status = read_status()
    if not status:
        return Ingestion()
    reasons = {'poll_limit_reached', 'session_request_budget_exhausted', 'operator_stopped', 'completed', 'interrupted'}
    values = {k: status.get(k) for k in ('source', 'state', 'overdue', 'updated_at', 'last_success_at',
              'next_poll_at', 'interval_seconds', 'requests_used', 'session_request_budget')}
    values.update(pipeline=status.get('target_pipeline'), has_error=bool(status.get('last_error')),
                  stop_reason=status.get('stop_reason') if status.get('stop_reason') in reasons else None)
    if status.get('runtime_mode') == 'daemon':
        import re
        pauses = {'disabled', 'monthly_budget', 'm4_unavailable', 'invalid_config',
                  'provider_error', 'connection_error', 'ledger_error', 'operator_stopped'}
        values.update(runtime_mode='daemon',
                      pause_reason=status.get('pause_reason') if status.get('pause_reason') in pauses else None,
                      budget_scope='project_month_utc',
                      budget_period=status.get('budget_period') if re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', str(status.get('budget_period', ''))) else None)
    return Ingestion(**values)


def response(data=None, **meta):
    return Envelope(data=Dataset(**clean(data or {})), meta=Meta(fetched_at=now(), **clean(meta)))


def numbers(text, low, high):
    values = sorted({int(v) for v in text.split(',') if v})
    if any(v < low or v > high for v in values):
        raise ValueError(f'Value must be between {low}–{high}')
    return values


def filters_for(p, collection):
    keys = COLLECTIONS[collection]
    filters = {}
    for key, value in [('year', numbers(p.years, 1900, 2200)), ('month', numbers(p.months, 1, 12)),
                       *[(d, sorted({v.upper() for v in getattr(p, d).split(',') if v})) for d in ('carrier', 'origin', 'dest')]]:
        if value:
            if key not in keys:
                raise ValueError(f'Table {collection} does not support filter {key}')
            filters[key] = {'$in': value}
    if collection.startswith('box_'):
        filters.update(var=p.var, population=p.population)
    return filters


def read_table(db, snapshot, collection, p):
    query = {'snapshot_id': snapshot, **filters_for(p, collection)}
    rows = list(db[collection].find(query, {'_id': 0, 'snapshot_id': 0})
                .sort([(k, 1) for k in COLLECTIONS[collection]]).limit(MAX_READ + 1))
    return rows[:MAX_READ], len(rows) > MAX_READ


def rollup(rows, keys):
    groups = defaultdict(list)
    for row in rows:
        groups[tuple(row.get(k) for k in keys)].append(row)
    # These M2 sufficient statistics must survive a presentation rollup too.
    # The base summarize() intentionally serves a smaller historical KPI contract.
    extra = ('cause_carrier', 'cause_weather', 'cause_nas', 'cause_security',
             'cause_late_aircraft', 'cancel_a', 'cancel_b', 'cancel_c', 'cancel_d')
    return [{**dict(zip(keys, key)), **summarize(group),
             **{field: math.fsum(r[field] for r in group)
                if all(r.get(field) is not None for r in group) else None
                for field in extra}}
            for key, group in sorted(groups.items())]


def paged(rows, p, export=False):
    if p.q:
        query = p.q.casefold()
        rows = [r for r in rows if query in ' '.join(str(v) for v in r.values()).casefold()]
    if p.sort:
        if rows and p.sort not in set().union(*(r.keys() for r in rows)):
            raise ValueError('Unsupported sort column')
        present = [r for r in rows if r.get(p.sort) is not None]
        absent = [r for r in rows if r.get(p.sort) is None]
        rows = sorted(present, key=lambda r: r[p.sort], reverse=p.order == 'desc') + absent
    count = len(rows)
    start = (p.page - 1) * p.page_size
    return rows if export else rows[start:start + p.page_size], count


def map_data(rows, top=150):
    if not rows:
        return [], [], []
    selected = sorted(rows, key=lambda r: r.get('flights', 0), reverse=True)[:top]
    located, missing = locate_routes(pd.DataFrame(selected))
    nodes = {}
    mapped = records(located)
    states = airport_states()
    for row in mapped:
        row['origin_state'] = states.get(row['origin'])
        row['dest_state'] = states.get(row['dest'])
        for side in ('origin', 'dest'):
            node = nodes.setdefault(row[side], {'code': row[side], 'name': row.get(side + '_name'),
                'lon': row[side + '_lon'], 'lat': row[side + '_lat'], 'state': states.get(row[side]), 'movements': 0})
            node['movements'] += row['flights']
    warnings = [f"Missing coordinates: {', '.join(missing['codes'])}; skipped {missing['routes']} routes on the map."] if missing['codes'] else []
    return mapped, list(nodes.values()), warnings


def airport_nodes(rows, dimension):
    """Locate airport aggregates without replacing counts with top-route movements."""
    reference = {r['code']: r for r in airport_reference().to_dict('records')}
    states = airport_states()
    nodes, missing = [], []
    for row in rows:
        code = row[dimension]
        ref = reference.get(code)
        if ref is None:
            missing.append(code)
            continue
        nodes.append({**row, 'code': code, 'name': ref['name'], 'lon': ref['longitude'],
                      'lat': ref['latitude'], 'state': states.get(code)})
    return nodes, missing


def metadata(db):
    run = active_run(db)
    data = {'catalog': [dict(source=r['_id'].get('source'), pipeline=r['_id'].get('pipeline_id'), documents=r['documents'])
                        for r in stream_catalog(db)], 'ingestion': ingestion(),
            'capabilities': {name: keys for name, keys in COLLECTIONS.items()}}
    if not run:
        return response(data, warnings=['No historical snapshot has been published. Streaming is served independently.'])
    coverage = run['manifest']['coverage']
    data.update(coverage=coverage, options={'years': sorted({v[:4] for v in coverage['months']}),
                'months': sorted({v[5:] for v in coverage['months']})},
                details={'tables': run['manifest']['tables'], 'exported_at': run['manifest'].get('exported_at_utc'),
                         'verified_at': run.get('verified_at'), 'status': 'published'})
    # Only operational metadata; never expose export file paths, env or connection strings.
    data['details']['tables'] = [{k: t[k] for k in ('suggested_collection', 'rows', 'keys', 'group', 'name') if k in t}
                                 for t in data['details']['tables']]
    return response(data, snapshot_id=run['_id'])


def historical(db, view, p: Filters, export=False):
    run = active_run(db)
    if not run:
        return response(warnings=['No historical snapshot is available. Load M2 output using the existing loader.'])
    snapshot = run['_id']
    if view == 'routes':
        years = numbers(p.years, 1900, 2200)
        if len(years) > 1:
            raise ValueError('Yearly routes: select exactly one year to avoid mixing aggregation grains')
        if not years:
            p = p.model_copy(update={'years': max(v[:4] for v in run['manifest']['coverage']['months'])})
    warnings = []
    coverage = run['manifest']['coverage']
    yearly_months = defaultdict(set)
    for period in coverage['months']:
        yearly_months[period[:4]].add(period[5:])
    partial = [y for y, months in yearly_months.items() if len(months) != 12]
    if partial:
        warnings.append('Years with fewer than 12 months: ' + ', '.join(partial) + '. Compare matching periods.')
    data = {'coverage': coverage}
    truncated = False
    if view == 'status':
        rows = [{'collection': t['suggested_collection'], 'documents': t['rows'],
                 'group': t['group'], 'keys': ', '.join(t['keys'])} for t in run['manifest']['tables']]
        data.update(ingestion=ingestion(), details={'status': 'published', 'verified_at': run.get('verified_at'),
                     'exported_at': run['manifest'].get('exported_at_utc')})
        data.update(series=rows, totals={'collections': len(rows), 'documents': sum(r['documents'] for r in rows),
                    'months': coverage['month_count'], 'flights': coverage['total_flights']})
    elif view == 'directory':
        if p.months or p.carrier or p.origin or p.dest:
            raise ValueError('The directory supports only year ranges and profile codes')
        monthly, a = read_table(db, snapshot, 'kpi_month_carrier', p)
        routes, b = read_table(db, snapshot, 'kpi_year_route', p)
        truncated = a or b
        catalog = carriers(pd.DataFrame(monthly)) if p.kind == 'carriers' else airports(pd.DataFrame(routes))
        if p.q and not catalog.empty:
            catalog = search(catalog, p.q, ['code', 'name', 'city', 'state'])
        rows = records(catalog) if not catalog.empty else []
        data['options'] = {'code': [r['code'] for r in rows]}
        profile = next((r for r in rows if r['code'] == p.code), rows[0] if rows and not p.code else {})
        data['profile'] = profile
        code = profile.get('code')
        if code and p.kind == 'carriers':
            data['series'] = [r for r in monthly if r['carrier'] == code]
            data['totals'] = summarize(data['series'])
            destinations = carrier_destinations(db, snapshot, code, numbers(p.years, 1900, 2200))
            data['details'] = {'destinations': destinations or [], 'supplement_available': destinations is not None}
        elif code:
            incident = [r for r in routes if r['origin'] == code or r['dest'] == code]
            peers = sorted({r['dest'] if r['origin'] == code else r['origin'] for r in incident} - {code})
            data['options']['peer'] = peers
            data['map_edges'], data['map_nodes'], more = map_data(rollup(incident, ['origin', 'dest']), p.top)
            warnings += more
            peers_data = []
            for peer in peers:
                pair = [r for r in incident if {r['origin'], r['dest']} == {code, peer}]
                peers_data.append({'peer': peer, **summarize(pair),
                                  'outbound': sum(r['flights'] for r in pair if r['origin'] == code),
                                  'inbound': sum(r['flights'] for r in pair if r['dest'] == code)})
            data['series'] = sorted(peers_data, key=lambda r: r['flights'], reverse=True)
            if p.peer:
                pair = [r for r in incident if {r['origin'], r['dest']} == {code, p.peer} and
                        (p.direction == 'both' or (r['origin'] == code if p.direction == 'outbound' else r['dest'] == code))]
                by_carrier = pair_carriers(db, snapshot, code, p.peer, numbers(p.years, 1900, 2200), p.direction)
                data['details'] = {'pair': pair, 'pair_totals': summarize(pair), 'carriers': by_carrier or [],
                                   'supplement_available': by_carrier is not None}
            data['totals'] = {'departures': profile.get('departures'), 'arrivals': profile.get('arrivals'),
                              'connections': len(peers), 'otp_operated': profile.get('otp_operated')}
        if not data.get('details', {}).get('supplement_available'):
            warnings.append('No airline–route supplement is available for this profile/pair; airline lists are not inferred from route counts.')
    else:
        if view == 'time':
            collection = TIME.get(p.grain or 'daily')
            if collection is None:
                raise ValueError('Invalid time aggregation grain')
        elif view == 'distributions':
            grain = p.grain or 'month_overall'
            if grain not in BOX_KEYS:
                raise ValueError('Invalid box plot aggregation grain')
            collection = 'box_' + grain
        elif view in HISTORY:
            collection = HISTORY[view]
        else:
            raise ValueError('Invalid data view')
        rows, truncated = read_table(db, snapshot, collection, p)
        data['capabilities'] = {'filters': COLLECTIONS[collection]}
        for dim in ('carrier', 'origin', 'dest'):
            if dim in COLLECTIONS[collection]:
                data.setdefault('options', {})[dim] = sorted({r[dim] for r in rows})
        if view != 'distributions':
            data['totals'] = summarize(rows)
        if view == 'overview':
            data['series'] = [dict(r, period=f"{r['year']:04d}-{r['month']:02d}-01") for r in rows]
        elif view == 'time':
            data['series'] = [dict(r, period=f"{r['year']:04d}-{r['month']:02d}-{r['day']:02d}") for r in rows] if collection == TIME['daily'] else rows
            if collection == TIME['daily'] and rows:
                daily = pd.DataFrame(data['series']).set_index(pd.to_datetime([r['period'] for r in data['series']])).sort_index()
                daily = daily.reindex(pd.date_range(daily.index.min(), daily.index.max()))
                daily['period'] = daily.index.strftime('%Y-%m-%d')
                daily['average7'] = daily.flights.rolling(7, min_periods=7).mean()
                data['series'] = records(daily)
        elif view in ('airlines', 'airports'):
            dim = 'carrier' if view == 'airlines' else 'origin'
            data['yearly'] = rollup(rows, ['year', dim])
            rows = [r for r in rollup(rows, [dim]) if r['flights'] >= p.minimum]
            ascending = p.metric in ('delay15_rate', 'cancel_rate', 'avg_arr_delay_net')
            rows.sort(key=lambda r: (r.get(p.metric) is None, (r.get(p.metric) or 0) * (1 if ascending else -1)))
            data['series'] = rows[:20]
            data['comparison'] = rows
            by_volume = sorted(rows, key=lambda r: r['flights'], reverse=True)
            data['share'] = by_volume[:15]
            if len(by_volume) > 15:
                data['share'].append({dim: 'Other', **summarize(by_volume[15:])})
            data['totals'] = summarize(rows)
        elif view == 'routes':
            rows = [r for r in rows if r['flights'] >= p.minimum]
            data['totals'] = summarize(rows)
            top = sorted(rows, key=lambda r: r['flights'], reverse=True)[:p.top]
            data['series'] = top
            data['map_edges'], data['map_nodes'], more = map_data(top, p.top)
            warnings += more
            warnings.append(f'Map/route flows display up to {p.top} routes by traffic; KPIs use rows matching the filters.')
        else:
            data['series'] = rows
    read = len(rows)
    data['rows'], count = paged(rows, p, export)
    if truncated:
        warnings.append(f'Read limited to {MAX_READ:,} rows. Narrow the filters; KPIs do not represent data beyond the limit.')
    return response(data, snapshot_id=snapshot, count=count, read=read, truncated=truncated,
                    warnings=warnings, page=p.page, page_size=p.page_size)


def stream_summary(rows):
    """Derived rates keep valid-delay and all-flight denominators separate."""
    result = summarize_windows(rows)
    flights, valid = result.get('flights'), result.get('dep_n')
    result['delay_coverage_rate'] = valid / flights if flights and valid is not None else None
    result['cancel_rate'] = result['cancelled'] / flights if flights and result.get('cancelled') is not None else None
    result['severe60_rate'] = result['delayed60'] / valid if valid and result.get('delayed60') is not None else None
    result['divert_rate'] = result['diverted'] / flights if flights and result.get('diverted') is not None else None
    return result


def observation_profiles(timeline):
    """Describe sampled windows, never claim distinct flights across windows."""
    profiles = {}
    for name, pattern in (('hourly', '%H:00'), ('daily', '%Y-%m-%d')):
        groups = defaultdict(list)
        for row in timeline:
            if row.get('flights') is not None:
                groups[row['period'].strftime(pattern)].append(row['flights'])
        profiles[name] = [dict(period=period, windows=len(values), mean_flights=sum(values)/len(values),
                               min_flights=min(values), max_flights=max(values))
                          for period, values in sorted(groups.items())]
    return profiles


def streaming(db, p: StreamFilters, export=False):
    for value in (p.start, p.end, p.window):
        if value is not None and value.tzinfo is None:
            raise ValueError('Timestamps must include a timezone')
    if p.start and p.end and p.start >= p.end:
        raise ValueError('start must precede end')
    for dim in ('carrier', 'origin', 'dest'):
        if getattr(p, dim) and dim not in SCOPES[p.scope]:
            raise ValueError(f'Scope {p.scope} does not support filter {dim}')
    rows, report = fetch_windows(db, p.source, p.pipeline, p.limit)
    data = {'ingestion': ingestion(), 'catalog': [dict(source=r['_id']['source'], pipeline=r['_id']['pipeline_id'], documents=r['documents'])
                                               for r in stream_catalog(db)]}
    warnings = []
    if p.source == 'simulated':
        warnings.append('The simulated source is test data, not real AviationStack data.')
    if report['invalid']:
        warnings.append(f"Skipped {report['invalid']} invalid documents.")
    if report['truncated']:
        warnings.append('Read results are limited and do not represent the entire streaming history.')
    updates = [r['ingested_at'] for r in rows if r['ingested_at']]
    common = dict(source=p.source, pipeline=p.pipeline, scope=p.scope, read=report['read'], invalid=report['invalid'],
                  truncated=report['truncated'], warnings=warnings, latest_ingested_at=max(updates) if updates else None,
                  page=p.page, page_size=p.page_size)
    if not rows:
        return response(data, **common)
    anchor = max(r['window_end_utc'] for r in rows)
    cutoff = anchor - timedelta(hours=p.hours) if p.hours else None
    recent = [r for r in rows if (not cutoff or r['window_end_utc'] >= cutoff) and
              (not p.start or r['window_start_utc'] >= p.start) and (not p.end or r['window_start_utc'] < p.end)]
    data['options'] = {'scope': [s for s in SCOPES if any(r['scope'] == s for r in recent)]}
    selected = [r for r in recent if r['scope'] == p.scope]
    for dim in SCOPES[p.scope]:
        data['options'][dim] = sorted({r[dim] for r in selected})
        chosen = {s.upper() for s in getattr(p, dim).split(',') if s}
        if chosen:
            selected = [r for r in selected if r[dim] in chosen]
    groups = defaultdict(list)
    for row in selected:
        groups[(row['window_start_utc'], row['window_end_utc'])].append(row)
    keys = sorted(groups, reverse=True)
    data['windows'] = [{'start': a, 'end': b} for a, b in keys]
    if not keys:
        return response(data, **common)
    key = next((k for k in keys if k[0] == p.window), None) if p.window else keys[0]
    if key is None:
        raise ValueError('The selected window is no longer within the query scope')
    data['totals'] = stream_summary(groups[key])
    timeline = [{'period': a, 'window_end': b, **stream_summary(group)} for (a, b), group in sorted(groups.items())]
    durations = {(b - a).total_seconds() for a, b in keys}
    if len(durations) == 1:
        step = next(iter(durations))
        if step and (keys[0][0] - keys[-1][0]).total_seconds() / step <= 5000:
            existing = {r['period']: r for r in timeline}
            value = keys[-1][0]
            timeline = []
            while value <= keys[0][0]:
                timeline.append(existing.get(value, {'period': value, 'flights': None, 'on_time': None, 'delayed15': None, 'delayed60': None}))
                value += timedelta(seconds=step)
    data['series'] = timeline
    data['profile'] = observation_profiles(timeline)
    current = [r for r in recent if (r['window_start_utc'], r['window_end_utc']) == key]
    data['rankings'] = {dim: [{**r, **stream_summary([r])} for r in current if r['scope'] == dim]
                        for dim in SCOPES if dim != 'all'}
    states = airport_states()
    for dim in ('origin', 'dest'):
        for row in data['rankings'][dim]:
            row['state'] = states.get(row[dim])
    enrich(data['profile'], groups[key], recent, current)
    for dim in ('origin', 'dest'):
        points, missing = airport_nodes(data['rankings'][dim], dim)
        data['profile'][dim + '_nodes'] = points
        if missing:
            warnings.append(f"Missing coordinates {dim}: {', '.join(missing)}; retained in rankings.")
    if not data['profile']['distribution']['complete']:
        warnings.append('This window lacks complete M4 delay-distribution supplements; quartiles are not inferred from averages.')
    routes = data['rankings']['origin_dest']
    data['comparison'] = routes
    data['map_edges'], data['map_nodes'], more = map_data(routes)
    warnings.extend(more)
    allowed = {'source', 'pipeline_id', 'scope', 'window_start_utc', 'window_end_utc', 'carrier', 'origin', 'dest',
               'flights', 'dep_n', 'on_time', 'delayed15', 'delayed60', 'cancelled', 'diverted', 'sum_dep_delay', 'revision', 'ingested_at', 'delay_basis', 'legacy'}
    visible = [{k: v for k, v in r.items() if k in allowed} for r in sorted(selected, key=lambda r: r['window_start_utc'], reverse=True)]
    data['rows'], count = paged(visible, p, export)
    data['details'] = {'legacy_count': sum(r['legacy'] for r in rows), 'anchor': anchor,
                       'count_basis': 'flight_key distinct within one source/window/group; not unique physical flights across windows'}
    return response(data, window_start=key[0], window_end=key[1], count=count, **common)
