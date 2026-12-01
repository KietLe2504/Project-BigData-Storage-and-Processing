"""Derived chart data from one published historical year; no source requests."""
from collections import defaultdict
from datetime import date, timedelta
import math


def network_metrics(routes, damping=.85, iterations=100):
    nodes = sorted({r[k] for r in routes for k in ('origin', 'dest')})
    if not nodes:
        return []
    outgoing, incoming, neighbors = defaultdict(dict), defaultdict(set), defaultdict(set)
    for r in routes:
        a, b, weight = r['origin'], r['dest'], r['flights']
        if weight <= 0:
            continue
        outgoing[a][b] = outgoing[a].get(b, 0) + weight
        incoming[b].add(a)
        neighbors[a].add(b)
        neighbors[b].add(a)
    score = dict.fromkeys(nodes, 1 / len(nodes))
    for _ in range(iterations):
        dangling = sum(score[a] for a in nodes if not outgoing[a]) / len(nodes)
        nxt = dict.fromkeys(nodes, (1 - damping) / len(nodes) + damping * dangling)
        for a, edges in outgoing.items():
            total = sum(edges.values())
            if total:
                for b, weight in edges.items():
                    nxt[b] += damping * score[a] * weight / total
        if max(abs(nxt[a] - score[a]) for a in nodes) < 1e-12:
            score = nxt
            break
        score = nxt
    return sorted([dict(code=a, pagerank=score[a], degree=len(neighbors[a]),
                        in_degree=len(incoming[a]), out_degree=len(outgoing[a])) for a in nodes],
                  key=lambda r: r['pagerank'], reverse=True)


def holidays(year):
    def nth(month, weekday, n):
        first = date(year, month, 1)
        return first + timedelta(days=(weekday-first.weekday()) % 7 + 7*(n-1))
    memorial = date(year, 5, 31)
    return {date(year, 1, 1): "New Year's Day", nth(1, 0, 3): 'MLK Day',
            nth(2, 0, 3): "Presidents' Day", memorial-timedelta(days=memorial.weekday()): 'Memorial Day',
            date(year, 6, 19): 'Juneteenth', date(year, 7, 4): 'Independence Day',
            nth(9, 0, 1): 'Labor Day', nth(10, 0, 2): 'Columbus Day',
            date(year, 11, 11): 'Veterans Day', nth(11, 3, 4): 'Thanksgiving',
            date(year, 12, 25): 'Christmas'}


def historical_supplement(routes, hierarchy, calendar):
    groups = defaultdict(list)
    for r in hierarchy:
        groups[r['origin']].append(r)
    concentration = []
    for origin, rows in groups.items():
        flights = sum(r['flights'] for r in rows)
        concentration.append(dict(origin=origin, flights=flights,
                                  hhi=sum((r['flights']/flights)**2 for r in rows)*10000 if flights else None,
                                  airlines=len(rows)))
    baselines = defaultdict(lambda: [0, 0])
    for r in routes:
        if r.get('sum_arr_delay') is not None and r.get('arr_n'):
            baselines[r['origin']][0] += r['sum_arr_delay']
            baselines[r['origin']][1] += r['arr_n']
    deviations = []
    for r in routes:
        total, n = baselines[r['origin']]
        if n and r.get('arr_n') and r.get('sum_arr_delay') is not None:
            delay = r['sum_arr_delay']/r['arr_n']
            deviations.append(dict(origin=r['origin'], dest=r['dest'], route=f"{r['origin']} → {r['dest']}",
                                   flights=r['flights'], baseline=total/n, route_delay=delay, delta=delay-total/n))
    weekday = defaultdict(list)
    dated = []
    for r in calendar:
        day = date(int(r['year']), int(r['month']), int(r['day']))
        rate = r.get('cancel_rate')
        if rate is not None:
            weekday[day.weekday()].append(rate)
            dated.append((day, r, rate))
    anomalies = []
    for day, r, rate in dated:
        rates = weekday[day.weekday()]
        mean = sum(rates)/len(rates)
        sd = math.sqrt(sum((x-mean)**2 for x in rates)/len(rates))
        anomalies.append(dict(period=day.isoformat(), flights=r['flights'], cancel_rate=rate,
                              baseline=mean, delta_pp=(rate-mean)*100, z=(rate-mean)/sd if sd else 0,
                              holiday=holidays(day.year).get(day, '')))
    return dict(airport_concentration=sorted(concentration, key=lambda r: r['flights'], reverse=True),
                network_metrics=network_metrics(routes),
                route_deviation=sorted(deviations, key=lambda r: r['flights'], reverse=True),
                anomalies=sorted(anomalies, key=lambda r: abs(r['z']), reverse=True)[:30])
