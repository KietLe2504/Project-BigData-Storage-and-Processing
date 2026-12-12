"""Bounded, source/window separated chart supplements; no upstream requests."""
from api.geography import airport_states


def distributions(rows):
    stats, bins = [], []
    for r in rows:
        d = r.get('departure_distribution')
        if d is None:
            continue
        dims = {k: r[k] for k in ('carrier','origin','dest') if r[k] != '.'}
        label = ' · '.join(dims.values()) or 'Overall'
        stats.append({**dims, **{k: v for k,v in d.items() if k != 'bins'}, 'group': label, 'provenance': r.get('distribution_provenance', 'unspecified')})
        bins.extend({**dims, **b, 'group': label} for b in d['bins'])
    complete = bool(rows) and len(stats) == len(rows)
    return dict(complete=complete, available_groups=len(stats), expected_groups=len(rows),
                statistics=stats, bins=bins if complete else [],
                below_range=sum(s['below_range'] for s in stats), above_range=sum(s['above_range'] for s in stats))


def enrich(profile, selected, recent, current):
    profile['distribution'] = distributions(selected)
    profile['carrier_distribution'] = distributions([r for r in current if r['scope'] == 'carrier'])
    for scope in ('origin', 'dest'):
        profile[scope + '_distribution'] = distributions([r for r in current if r['scope'] == scope])
    states = airport_states()
    profile['hierarchy'] = [{k:r[k] for k in ('carrier','origin','flights')} |
                            {'state':states.get(r['origin'],'Outside US / Unknown')}
                            for r in current if r['scope'] == 'carrier_origin']
    profile['dest_hierarchy'] = [{'carrier': r['carrier'], 'origin': r['dest'],
                                  'flights': r['flights'], 'state': states.get(r['dest'], 'Outside US / Unknown')}
                                 for r in current if r['scope'] == 'carrier_dest']
    profile['carrier_timeline'] = [{'period':r['window_start_utc'], 'window_end':r['window_end_utc'],
                                     'carrier':r['carrier'], 'flights':r['flights']}
                                    for r in recent if r['scope'] == 'carrier']
    for dim in ('origin', 'dest'):
        profile[dim + '_timeline'] = [{'period': r['window_start_utc'], 'window_end': r['window_end_utc'],
                                       dim: r[dim], 'flights': r['flights']}
                                      for r in recent if r['scope'] == dim]
    return profile
