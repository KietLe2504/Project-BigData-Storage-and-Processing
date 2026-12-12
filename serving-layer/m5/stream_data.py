"""Validated stream windows and read-only compatibility with earlier schemas."""
from datetime import datetime, timedelta, timezone
import hashlib
import math
from m5.contracts import canonical
from m5.stream_distribution import validate_distribution

SCOPES = {'all': (), 'carrier': ('carrier',), 'origin': ('origin',), 'dest': ('dest',),
          'carrier_origin': ('carrier', 'origin'), 'carrier_dest': ('carrier', 'dest'),
          'origin_dest': ('origin', 'dest'), 'carrier_origin_dest': ('carrier', 'origin', 'dest')}
SCOPE_LABELS = {'all': 'Overall', 'carrier': 'Airlines', 'origin': 'Origin airport', 'dest': 'Destination airport',
                'carrier_origin': 'Airline × origin airport', 'carrier_dest': 'Airline × destination airport',
                'origin_dest': 'Routes', 'carrier_origin_dest': 'Airline × route'}
COUNTS = {'flights', 'cancelled', 'diverted', 'dep_n', 'arr_n', 'on_time', 'delayed15', 'delayed60'}
SUMS = {'sum_dep_delay', 'sum_arr_delay'}
DIMENSIONS = ('carrier', 'origin', 'dest')
REQUIRED = {'pipeline_id', 'source', 'window_start', 'window_end', 'revision', 'dimensions', 'metrics'}


def timestamp(value, *, legacy=False):
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    else:
        raise ValueError('Window timestamps must be ISO strings or datetimes')
    if parsed.tzinfo is None:
        if not legacy:
            raise ValueError('Window timestamps must contain a timezone')
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def scope_for(dimensions):
    return next(key for key, fields in SCOPES.items() if set(fields) == set(dimensions))


def normalize_record(record):
    """Seven-field input → flat v2 storage; preserve the previous logical _id."""
    if not isinstance(record, dict) or set(record) != REQUIRED:
        raise ValueError('Streaming record fields do not match M4_TO_M5.md')
    if record['source'] not in ('aviationstack', 'simulated'):
        raise ValueError('source must be aviationstack or simulated')
    pipeline, revision = record['pipeline_id'], record['revision']
    if not isinstance(pipeline, str) or not pipeline.strip() or len(pipeline) > 160:
        raise ValueError('pipeline_id is required (maximum 160 characters)')
    if not isinstance(revision, int) or isinstance(revision, bool) or not 0 <= revision < 2**63:
        raise ValueError('revision must be a nonnegative durable integer')
    dims, metrics = record['dimensions'], record['metrics']
    if not isinstance(dims, dict) or set(dims) - set(DIMENSIONS):
        raise ValueError('Unknown dimensions')
    if any(not isinstance(v, str) or not v.strip() or v == '.' or len(v) > 16 for v in dims.values()):
        raise ValueError('Dimensions must be nonempty codes, not display placeholders')
    if not isinstance(metrics, dict) or 'flights' not in metrics or set(metrics) - (COUNTS | SUMS):
        raise ValueError('Unsupported streaming metric or missing flights')
    for key, value in metrics.items():
        valid = (type(value) in (int, float) and math.isfinite(value)) if key in SUMS else (
            isinstance(value, int) and not isinstance(value, bool) and 0 <= value < 2**63)
        if not valid or (key == 'sum_dep_delay' and value < 0):
            raise ValueError(f'Invalid streaming metric: {key}')
    for key in (COUNTS - {'flights'}) & set(metrics):
        if metrics[key] > metrics['flights']:
            raise ValueError(f'{key} cannot exceed flights')
    if {'delayed60', 'delayed15'} <= set(metrics) and metrics['delayed60'] > metrics['delayed15']:
        raise ValueError('delayed60 must be a subset of delayed15')
    if {'dep_n', 'on_time', 'delayed15'} <= set(metrics):
        if metrics['on_time'] + metrics['delayed15'] != metrics['dep_n']:
            raise ValueError('Departure counts must reconcile with dep_n')
    metrics = {key: float(value) if key in SUMS else value for key, value in metrics.items()}
    start, end = timestamp(record['window_start']), timestamp(record['window_end'])
    if start >= end:
        raise ValueError('window_start must precede window_end')
    identity = [record['source'], pipeline, start.isoformat(), end.isoformat(), dims]
    business = {'pipeline_id': pipeline, 'source': record['source'], 'window_start': start.isoformat(),
                'window_end': end.isoformat(), 'dimensions': dims, 'metrics': metrics}
    return {'_id': hashlib.sha256(canonical(identity).encode()).hexdigest(), 'schema_version': 2,
            'pipeline_id': pipeline, 'source': record['source'], 'window_start_utc': start,
            'window_end_utc': end, 'date': start.strftime('%Y-%m-%d'),
            'window_start': start.strftime('%H:%M:%S'), 'window_end': end.strftime('%H:%M:%S'),
            'scope': scope_for(dims), 'dimensions_key': canonical(dims),
            **{key: dims.get(key, '.') for key in DIMENSIONS}, **metrics,
            'delay_basis': 'departure' if {'dep_n', 'sum_dep_delay'} & set(metrics) else (
                'arrival' if {'arr_n', 'sum_arr_delay'} & set(metrics) else 'unknown'),
            'revision': revision,
            'business_sha256': hashlib.sha256(canonical(business).encode()).hexdigest(),
            'payload_sha256': hashlib.sha256(canonical({**business, 'revision': revision}).encode()).hexdigest(),
            'ingested_at': datetime.now(timezone.utc)}


def input_record(document):
    if 'window_start_utc' in document:
        start, end = (timestamp(document[k], legacy=True) for k in ('window_start_utc', 'window_end_utc'))
    elif 'date' in document and isinstance(document.get('window_start'), str) and 'T' not in document['window_start']:
        start = timestamp(f"{document['date']}T{document['window_start']}+00:00")
        end = timestamp(f"{document['date']}T{document['window_end']}+00:00")
        if end <= start:
            end += timedelta(days=1)
    else:
        start, end = (timestamp(document[k], legacy=True) for k in ('window_start', 'window_end'))
    dims = document.get('dimensions')
    if dims is None:
        dims = {key: document[key] for key in DIMENSIONS if document.get(key) not in (None, '', '.')}
    metrics = document.get('metrics')
    if metrics is None:
        metrics = {key: document[key] for key in COUNTS | SUMS if document.get(key) is not None}
    return {'pipeline_id': document['pipeline_id'], 'source': document['source'], 'window_start': start,
            'window_end': end, 'revision': document.get('revision', 0), 'dimensions': dims, 'metrics': metrics}


def read_document(document):
    view = normalize_record(input_record(document))
    view['ingested_at'] = timestamp(document['ingested_at'], legacy=True) if document.get('ingested_at') else None
    view['legacy'] = document.get('schema_version') != 2
    if 'departure_distribution' in document:
        try:
            view['departure_distribution'] = validate_distribution(document['departure_distribution'], view)
            view['distribution_provenance'] = document.get('distribution_provenance', 'unspecified')
        except (ValueError, TypeError, KeyError):
            view['distribution_invalid'] = True
    return view


def same_business(previous, candidate):
    try:
        return read_document(previous)['business_sha256'] == candidate['business_sha256']
    except (KeyError, ValueError, TypeError, StopIteration):
        return False


def summarize_windows(rows):
    """Sum one source/pipeline/window/scope only. Do not count across grains."""
    rows = list(rows)
    if not rows:
        return {}
    identities = {(r['source'], r['pipeline_id'], r['scope'], r['window_start_utc'], r['window_end_utc']) for r in rows}
    if len(identities) != 1:
        raise ValueError('Select one source, pipeline, window and grouping level before summing')
    result = {key: sum(r[key] for r in rows) if all(key in r for r in rows) else None for key in COUNTS | SUMS}
    if result['dep_n'] is None and {r['delay_basis'] for r in rows} == {'departure'}:
        if all(result[k] is not None for k in ('on_time', 'delayed15')):
            result['dep_n'] = result['on_time'] + result['delayed15']
    n = result['dep_n']
    result['otp_departure'] = result['on_time'] / n if n and result['on_time'] is not None else None
    result['delay15_rate'] = result['delayed15'] / n if n and result['delayed15'] is not None else None
    result['avg_dep_delay_pos'] = result['sum_dep_delay'] / n if n and result['sum_dep_delay'] is not None else None
    return result


def fetch_windows(db, source, pipeline_id, limit=20000):
    if source not in ('aviationstack', 'simulated') or not isinstance(pipeline_id, str):
        raise ValueError('Choose an explicit source and pipeline')
    if not 1 <= limit <= 50000:
        raise ValueError('Invalid query limit')
    documents = list(db.stream_window_kpi.find({'source': source, 'pipeline_id': pipeline_id})
                     .sort([('date', -1), ('window_start_utc', -1), ('window_start', -1)]).limit(limit + 1))
    valid, invalid = [], 0
    for document in documents[:limit]:
        try:
            valid.append(read_document(document))
        except (KeyError, ValueError, TypeError, StopIteration):
            invalid += 1
    valid.sort(key=lambda r: (r['window_start_utc'], r['window_end_utc'], r['dimensions_key']))
    return valid, {'invalid': invalid, 'truncated': len(documents) > limit, 'read': min(len(documents), limit)}


def stream_catalog(db):
    return list(db.stream_window_kpi.aggregate([
        {'$group': {'_id': {'source': '$source', 'pipeline_id': '$pipeline_id'}, 'documents': {'$sum': 1}}},
        {'$sort': {'_id.source': 1, '_id.pipeline_id': 1}},
    ]))
