"""Optional departure statistics from deduplicated M4 observations.
Quartiles use linear interpolation (R-7) over ALL valid delays.
Five-minute bins cover [-60,240); tails remain explicit counts.
"""
from collections import Counter
import math


def departure_distribution(values):
    values = sorted(float(v) for v in values)
    if any(not math.isfinite(v) for v in values):
        raise ValueError('Departure delays must be finite')
    n = len(values)
    def q(p):
        if not n:
            return None
        x = (n-1)*p
        lo, hi = math.floor(x), math.ceil(x)
        return values[lo]*(hi-x) + values[hi]*(x-lo) if hi != lo else values[lo]
    bins = Counter(math.floor(v/5)*5 for v in values if -60 <= v < 240)
    return dict(version=1, n=n, bin_width=5, range_start=-60, range_end=240,
                below_range=sum(v < -60 for v in values), above_range=sum(v >= 240 for v in values),
                bins=[dict(bucket=b,n=bins[b]) for b in sorted(bins)],
                min=values[0] if n else None, q1=q(.25), median=q(.5), q3=q(.75), max=values[-1] if n else None)


def validate_distribution(value, metrics):
    required = {'version','n','bin_width','range_start','range_end','below_range','above_range','bins','min','q1','median','q3','max'}
    if not isinstance(value, dict) or set(value) != required:
        raise ValueError('Invalid departure distribution fields')
    ints = ('version','n','bin_width','range_start','range_end','below_range','above_range')
    if any(type(value[k]) is not int for k in ints):
        raise ValueError('Distribution counts/bounds must be integers')
    if tuple(value[k] for k in ('version','bin_width','range_start','range_end')) != (1,5,-60,240):
        raise ValueError('Unsupported distribution version/bounds')
    if value['n'] != metrics.get('dep_n') or min(value['n'],value['below_range'],value['above_range']) < 0:
        raise ValueError('Distribution must reconcile with dep_n')
    if not isinstance(value['bins'], list) or len(value['bins']) > 60:
        raise ValueError('Distribution bins must be bounded')
    seen = set()
    for row in value['bins']:
        if (not isinstance(row,dict) or set(row) != {'bucket','n'} or type(row['bucket']) is not int or
            type(row['n']) is not int or row['n'] <= 0 or row['bucket'] % 5 or
            not -60 <= row['bucket'] < 240 or row['bucket'] in seen):
            raise ValueError('Invalid or duplicate distribution bin')
        seen.add(row['bucket'])
    if sum(r['n'] for r in value['bins']) + value['below_range'] + value['above_range'] != value['n']:
        raise ValueError('Bins and tails do not reconcile')
    stats = [value[k] for k in ('min','q1','median','q3','max')]
    if not value['n']:
        if any(v is not None for v in stats):
            raise ValueError('Empty distribution must have null statistics')
    elif any(type(v) not in (int,float) or not math.isfinite(v) for v in stats) or stats != sorted(stats):
        raise ValueError('Distribution statistics must be finite and ordered')
    return value
