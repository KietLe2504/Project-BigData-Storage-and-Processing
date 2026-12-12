import { lazy, Suspense, useId } from 'react'
import { Chart, axis, bars, donut, line, sankey, type Option } from './Chart'
import { COLORS, LABELS, fmt, num, type Dataset, type Meta, type Row } from '../data'
import type { Update } from './DataTable'
import {
  StreamingAdvanced,
  StreamingDistribution,
  ObservationCalendar,
  CarrierRiver,
} from './StreamingAdvanced'

const RouteMap = lazy(() => import('./RouteMap'))
const metrics: [string, string][] = [
  ['flights', 'Flights / window'],
  ['otp_departure', 'On time / valid sample'],
  ['delay15_rate', 'Delay ≥15 min rate'],
  ['cancel_rate', 'Cancellation rate'],
  ['avg_dep_delay_pos', 'Mean positive delay (min)'],
]

function Control({
  label,
  value,
  options,
  change,
}: {
  label: string
  value: string
  options: [string, string][]
  change: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([v, text]) => (
          <option value={v} key={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

function Plot(props: Parameters<typeof Chart>[0]) {
  return props.rows?.length ? (
    <Chart {...props} />
  ) : (
    <section className="panel chart-panel stream-empty">
      <p className="eyebrow">{props.kicker}</p>
      <h2>{props.title}</h2>
      <p className="notice">No matching samples for this chart in the current scope.</p>
      <p className="muted">{props.note}</p>
    </section>
  )
}

function trend(rows: Row[], fields: [string, string][], percent = false): Option {
  const option = line(rows, 'period', fields, percent)
  option.xAxis = {
    ...(option.xAxis as object),
    axisLabel: {
      color: '#a4b3ce',
      hideOverlap: true,
      formatter: (v: string) => v.slice(5, 16).replace('T', '\n'),
    },
  }
  if (percent) option.yAxis = { ...axis('%'), min: 0, max: 100 }
  return option
}

function tree(rows: Row[], dim: string): Option {
  const sorted = [...rows]
    .filter((r) => (num(r.flights) ?? 0) > 0)
    .sort((a, b) => Number(b.flights) - Number(a.flights))
  const nodes = sorted.slice(0, 12).map((r, i) => ({
    name: String(r[dim]),
    value: r.flights,
    itemStyle: { color: COLORS[i % COLORS.length] },
  }))
  const other = sorted.slice(12).reduce((sum, r) => sum + Number(r.flights), 0)
  if (other) nodes.push({ name: 'Other groups', value: other, itemStyle: { color: '#697b9e' } })
  return {
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'treemap',
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        top: 12,
        bottom: 12,
        left: 0,
        right: 0,
        label: { show: true, formatter: '{b}\n{c}', color: '#090e1c', fontSize: 13 },
        itemStyle: { borderColor: '#111b2d', borderWidth: 4, gapWidth: 4 },
        data: nodes,
      },
    ],
  }
}

function bubble(rows: Row[], dim: string): Option {
  // Keep actual coordinates. Coincident groups share a label and a complete tooltip.
  const locations = new Map<string, Row[]>()
  for (const row of rows) {
    const key = `${row.flights}|${row.delay15_rate}`
    locations.set(key, [...(locations.get(key) || []), row])
  }
  const labelled = new Set<string>()
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { name: string; value: number[]; location: string } }) => {
        const matches = locations.get(p.data.location) || []
        return (
          `Flights / group / window: ${fmt(p.data.value[0])}
Delay ≥15 min: ${fmt(p.data.value[1] / 100, 'delay15_rate')}\n` +
          matches.map((r) => `${r[dim]} · delay sample: ${fmt(r.dep_n)}`).join('\n')
        )
      },
    },
    grid: { left: 65, right: 35, top: 38, bottom: 55 },
    xAxis: { ...axis('Flights / window'), min: 0 },
    yAxis: { ...axis('Delay ≥15 min · %'), min: 0, max: 100 },
    series: [
      {
        type: 'scatter',
        name: 'Traffic × Delay Rate',
        data: rows.map((r) => {
          const location = `${r.flights}|${r.delay15_rate}`,
            first = !labelled.has(location)
          labelled.add(location)
          const count = locations.get(location)!.length
          return {
            name: String(r[dim]),
            location,
            value: [r.flights, Number(r.delay15_rate) * 100, r.dep_n],
            label: { show: first, formatter: count > 1 ? `${count} groups` : String(r[dim]) },
          }
        }),
        symbolSize: (v: number[]) => Math.min(58, 10 + Math.sqrt(v[2]) * 3),
        itemStyle: { color: COLORS[2], opacity: 0.8, borderColor: '#f9d5a2', borderWidth: 1 },
        label: { show: true, formatter: '{b}', position: 'top', color: '#edf2ff', fontSize: 12 },
        labelLayout: { hideOverlap: true },
      },
    ],
  }
}

function matrix(rows: Row[], x: string, y: string, metric = 'flights'): Option {
  const usable = [...rows]
    .filter((r) => num(r[metric]) !== null)
    .sort((a, b) =>
      metric === 'mean_flights'
        ? String(a.day).localeCompare(String(b.day)) || String(a.hour).localeCompare(String(b.hour))
        : Number(b.flights) - Number(a.flights),
    )
    .slice(0, metric === 'mean_flights' ? 336 : 60)
  const xs = [...new Set(usable.map((r) => String(r[x])))],
    ys = [...new Set(usable.map((r) => String(r[y])))]
  return {
    legend: { show: false },
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { name: string; value: number[] } }) =>
        `${p.data.name}\n${LABELS[metric] || metric}: ${fmt(p.data.value[2], metric)}`,
    },
    grid: { left: 70, right: 24, top: 18, bottom: 92 },
    xAxis: {
      type: 'category',
      data: xs,
      axisLabel: { hideOverlap: true, rotate: xs.length > 8 ? 45 : 0 },
    },
    yAxis: { type: 'category', data: ys, axisLabel: { hideOverlap: true } },
    visualMap: {
      min: 0,
      max: Math.max(1, ...usable.map((r) => Number(r[metric]))),
      orient: 'horizontal',
      bottom: 0,
      left: 'center',
      inRange: { color: ['#19334e', '#4ed8bb', '#879dff'] },
      textStyle: { color: '#a4b3ce' },
    },
    series: [
      {
        type: 'heatmap',
        name: LABELS[metric] || metric,
        data: usable.map((r) => ({
          name: `${r[y]} × ${r[x]}`,
          value: [xs.indexOf(String(r[x])), ys.indexOf(String(r[y])), r[metric]],
        })),
        itemStyle: { borderWidth: 2, borderColor: '#111b2d' },
      },
    ],
  }
}

function stack(rows: Row[]): Option {
  const labels = ['<15 min', '15–59 min', '≥60 min']
  return {
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: rows.map((r) => String(r.period).slice(5, 16).replace('T', '\n')),
      axisLabel: { hideOverlap: true },
    },
    yAxis: { ...axis('% valid delay samples'), min: 0, max: 100 },
    dataZoom: [
      { type: 'inside', filterMode: 'none' },
      { type: 'slider', height: 12, bottom: 27 },
    ],
    series: labels.map((name, i) => ({
      name,
      type: 'bar',
      stack: 'valid',
      barMaxWidth: 38,
      itemStyle: { color: COLORS[i + 1] },
      data: rows.map((r) => {
        const n = num(r.dep_n),
          a = num(r.on_time),
          l = num(r.delayed15),
          s = num(r.delayed60)
        if (!n || a === null || l === null || s === null) return null
        return ([a, l - s, s][i] / n) * 100
      }),
    })),
  }
}

export function StreamingVisuals({
  data,
  meta,
  tab,
  params,
  update,
}: {
  data: Dataset
  meta: Meta
  tab: string
  params: URLSearchParams
  update: Update
}) {
  const rows = data.series as Row[],
    t = data.totals as Row
  const rankings = data.rankings as Record<string, Row[]>
  const metric = metrics.some(([k]) => k === params.get('stream_metric'))
    ? params.get('stream_metric')!
    : 'flights'
  const hourly = (data.profile?.hourly || []) as Row[],
    daily = (data.profile?.daily || []) as Row[]
  const observed = rows.filter((r) => num(r.flights) !== null)
  const valid = rows.filter((r) => (num(r.dep_n) ?? 0) > 0)
  const n = num(t.dep_n),
    a = num(t.on_time),
    l = num(t.delayed15),
    s = num(t.delayed60)
  const hasBuckets = n !== null && n > 0 && a !== null && l !== null && s !== null
  const note =
    'Selected window, entire source/pipeline; each view uses its own aggregation scope. Dimension filters above apply only to KPIs, pulse and data table.'

  if (tab === 'advanced')
    return <StreamingAdvanced data={data} meta={meta} params={params} update={update} />

  if (tab === 'pulse') {
    const kind = params.get('stream_chart') === 'bar' ? 'bar' : 'line'
    const volume = trend(rows, [['flights', 'Flights / window']])
    if (kind === 'bar') volume.xAxis = { ...(volume.xAxis as object), boundaryGap: true }
    if (kind === 'bar')
      volume.series = [
        {
          type: 'bar',
          name: 'Flights / window',
          data: rows.map((r) => r.flights),
          itemStyle: { color: COLORS[0], borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 32,
        },
      ]
    return (
      <>
        <div className="stream-view-toolbar">
          <div>
            <p className="eyebrow">TRAFFIC PULSE</p>
            <h2>Traffic Pulse &amp; Performance</h2>
            <p className="muted">{fmt(observed.length)} windows with data in range · UTC</p>
          </div>
          <Control
            label="Traffic pulse chart"
            value={kind}
            options={[
              ['line', 'Line & Area'],
              ['bar', 'Bar'],
            ]}
            change={(v) => update({ stream_chart: v })}
          />
        </div>
        <div className="chart-grid wide-left">
          <Plot
            title="Flights by Window"
            kicker="OBSERVATION PULSE"
            option={volume}
            rows={observed}
            zoom
            note="Observed flights in each UTC window; gaps remain blank. A flight may appear in multiple windows."
          />
          <Plot
            title="Departure Delay Breakdown"
            kicker="DEPARTURE MIX"
            option={donut(['<15 min', '15–59 min', '≥60 min'], hasBuckets ? [a, l! - s!, s] : [])}
            rows={hasBuckets ? [t] : []}
            note="Three non-overlapping groups within dep_n for the selected window. Cancellations/diversions are counted separately."
          />
        </div>
        <div className="chart-grid">
          <Plot
            title="On-Time Rate across Windows"
            kicker="PUNCTUALITY"
            option={trend(rows, [['otp_departure', 'On-time departure']], true)}
            rows={valid}
            zoom
            note="on_time / dep_n for each window. No valid samples means blank, not 0%."
          />
          <Plot
            title="Cancellations & Diversions over Time"
            kicker="DISRUPTIONS"
            option={trend(rows, [
              ['cancelled', 'Cancelled'],
              ['diverted', 'Diverted'],
            ])}
            rows={rows.filter((r) => num(r.cancelled) !== null || num(r.diverted) !== null)}
            zoom
            note="Two separate window metrics; they are not inferred as complements of delay groups."
          />
        </div>
      </>
    )
  }
  if (tab === 'time') {
    const cells = new Map<string, { day: string; hour: string; sum: number; n: number }>()
    for (const r of observed) {
      const period = String(r.period),
        day = period.slice(0, 10),
        hour = period.slice(11, 13) + ':00',
        key = day + hour
      const cell = cells.get(key) || { day, hour, sum: 0, n: 0 }
      cell.sum += Number(r.flights)
      cell.n++
      cells.set(key, cell)
    }
    const days = [...new Set([...cells.values()].map((r) => r.day))].sort().slice(-14)
    const heat = [...cells.values()]
      .filter((r) => days.includes(r.day))
      .map((r) => ({ day: r.day, hour: r.hour, mean_flights: r.sum / r.n, windows: r.n }))
    return (
      <>
        <p className="notice">
          Time views describe observed windows; there is insufficient history to establish
          seasonality. Averages use windows with data, not gaps treated as zero.
        </p>
        <div className="chart-grid">
          <Plot
            title="Mean Traffic by UTC Hour"
            kicker="HOURLY OBSERVATIONS"
            option={bars(hourly, 'period', 'mean_flights')}
            rows={hourly}
            note="Mean observed flights per window, grouped by UTC hour. See the alternative table for the number of windows per hour."
          />
          <Plot
            title="Observed Windows per Day"
            kicker="DAILY COVERAGE"
            option={bars(daily, 'period', 'windows')}
            rows={daily}
            note="Counts windows with data, not unique flights. Days without observations are not filled with zero."
          />
        </div>
        <Plot
          title="Day × Hour Traffic Heatmap"
          kicker="OBSERVATION HEATMAP"
          option={matrix(heat, 'hour', 'day', 'mean_flights')}
          rows={heat}
          height={380}
          note="Up to the last 14 days, grouped by UTC hour. Color = mean flights per window; missing cells stay blank."
        />
        <ObservationCalendar daily={daily} />
      </>
    )
  }
  if (tab === 'rank' || tab === 'airports') {
    const dim =
      tab === 'rank' ? 'carrier' : params.get('stream_airport') === 'dest' ? 'dest' : 'origin'
    const source = rankings[dim] || [],
      sorted = [...source]
        .filter((r) => num(r[metric]) !== null)
        .sort((a, b) => Number(b[metric]) - Number(a[metric]))
        .slice(0, 12)
    const points = source.filter((r) => (num(r.dep_n) ?? 0) > 0 && num(r.delay15_rate) !== null)
    const positive = source.filter((r) => (num(r.flights) ?? 0) > 0)
    return (
      <>
        <div className="stream-view-toolbar">
          <div>
            <p className="eyebrow">
              {tab === 'rank' ? 'AIRLINE INTELLIGENCE' : 'AIRPORT INTELLIGENCE'}
            </p>
            <h2>{tab === 'rank' ? 'Airline Performance' : 'Airport Traffic & Performance'}</h2>
          </div>
          <div className="stream-view-controls">
            {tab === 'airports' && (
              <Control
                label="Airport direction"
                value={dim}
                options={[
                  ['origin', 'Origin airport'],
                  ['dest', 'Destination airport'],
                ]}
                change={(v) => update({ stream_airport: v })}
              />
            )}
            <Control
              label="Streaming ranking metric"
              value={metric}
              options={metrics}
              change={(v) => update({ stream_metric: v })}
            />
          </div>
        </div>
        <p className="method-note">
          {note} Rates use each group's denominator, not averages of rates.
        </p>
        <div className="chart-grid">
          <Plot
            title={'Ranking ' + LABELS[dim].toLowerCase()}
            kicker="METRIC RANKING"
            option={bars(sorted, dim, metric, true)}
            rows={sorted}
            height={390}
            note={`12 groups with the highest ${LABELS[metric] || metric} ; a higher rank does not necessarily mean better performance. ${note}`}
          />
          <Plot
            title="Observed Flight Share"
            kicker="TRAFFIC TREEMAP"
            option={tree(source, dim)}
            rows={positive}
            height={390}
            note="Area is proportional to flights. Top 12 groups + Other; not market-wide aviation share."
          />
        </div>
        <div className={tab === 'rank' ? 'chart-grid' : ''}>
          <Plot
            title="Traffic × Delay Rate"
            kicker="PERFORMANCE BUBBLES"
            option={bubble(points, dim)}
            rows={points}
            height={380}
            note="X: flights/window · Y: delayed15/dep_n · size: valid delay sample. Overlapping groups share a position; tooltips list each group. Groups without denominators are excluded."
          />
          {tab === 'rank' && (
            <Plot
              title="Airline × Origin Airport"
              kicker="CARRIER AIRPORT HEATMAP"
              option={matrix(rankings.carrier_origin || [], 'origin', 'carrier')}
              rows={rankings.carrier_origin || []}
              height={380}
              note="60 busiest airline × airport pairs; uses only carrier_origin scope in the selected window."
            />
          )}
        </div>
        {tab === 'rank' && <CarrierRiver rows={(data.profile?.carrier_timeline || []) as Row[]} />}
      </>
    )
  }
  if (tab === 'network') {
    const routes = [...(data.comparison as Row[])].sort(
      (a, b) => Number(b.flights) - Number(a.flights),
    )
    const top = routes.slice(0, 12).map((r) => ({ ...r, route: r.origin + ' → ' + r.dest }))
    return (
      <>
        <p className="method-note">
          {note} The map shows airport connections, not current aircraft GPS positions.
        </p>
        <Suspense fallback={<div className="skeleton chart-skeleton" />}>
          <RouteMap edges={data.map_edges as Row[]} nodes={data.map_nodes as Row[]} />
        </Suspense>
        <div className="chart-grid">
          <Plot
            title="Observed Flight Flows"
            kicker="ROUTE SANKEY"
            option={sankey(routes)}
            rows={routes.slice(0, 20)}
            height={430}
            note="20 busiest routes; each link uses origin_dest scope without adding other aggregation levels."
          />
          <Plot
            title="Airport Connections"
            kicker="ROUTE HEATMAP"
            option={matrix(routes, 'dest', 'origin')}
            rows={routes.slice(0, 60)}
            height={430}
            note="60 busiest routes. Missing cells stay blank, not zero-flight routes."
          />
        </div>
        <Plot
          title="Most-Observed Routes"
          kicker="ROUTE LEADERBOARD"
          option={bars(top, 'route', 'flights', true)}
          rows={top}
          height={390}
          note="12 busiest routes in the selected window; not extrapolated to the entire network."
        />
      </>
    )
  }
  if (tab === 'delay')
    return (
      <>
        <StreamingDistribution data={data} params={params} update={update} />
        <p className="notice">
          The three delay groups come from window aggregates. Histogram, Box Plot and Violin below
          use M4 supplements computed from valid departure delays after observation deduplication.
        </p>
        <Plot
          title="Delay Breakdown across Windows"
          kicker="100% STACKED DEPARTURE MIX"
          option={stack(rows)}
          rows={valid.filter((r) =>
            ['on_time', 'delayed15', 'delayed60'].every((k) => num(r[k]) !== null),
          )}
          zoom
          height={370}
          note="Each bar represents 100% of dep_n: <15, 15–59 and ≥60 minutes. Windows missing any group stay blank; cancellations are excluded."
        />
        <div className="chart-grid">
          <Plot
            title="Mean Positive Delay by Window"
            kicker="DELAY INTENSITY"
            option={trend(rows, [['avg_dep_delay_pos', 'Mean positive delay · min']])}
            rows={rows.filter((r) => num(r.avg_dep_delay_pos) !== null)}
            zoom
            note="sum_dep_delay / dep_n, including valid zero-delay samples in the denominator. Not the mean of delayed flights only."
          />
          <Plot
            title="Delay Severity over Time"
            kicker="DELAY COUNTS"
            option={trend(rows, [
              ['on_time', '<15 min'],
              ['delayed15', '≥15 min'],
              ['delayed60', '≥60 min'],
            ])}
            rows={valid}
            zoom
            note="Delay ≥60 min is a subset of delay ≥15 min; the three lines must not be added into total flights."
          />
        </div>
      </>
    )
  // Quality plots augment the source-status panel in StreamingPage.
  const coverage = num(t.delay_coverage_rate)
  return (
    <div className="chart-grid">
      <Plot
        title="Window Delay Coverage"
        kicker="VALID DELAY COVERAGE"
        option={donut(
          ['Valid delay samples', 'No valid delay samples'],
          coverage !== null ? [num(t.dep_n), Number(t.flights) - Number(t.dep_n)] : [],
        )}
        rows={coverage !== null ? [t] : []}
        note={`dep_n / flights = ${fmt(coverage, 'delay_coverage_rate')}. Missing delay does not mean a flight was on time or cancelled.`}
      />
      <Plot
        title="Delay Coverage over Time"
        kicker="COVERAGE TREND"
        option={trend(rows, [['delay_coverage_rate', 'Valid delay / flights']], true)}
        rows={rows.filter((r) => num(r.delay_coverage_rate) !== null)}
        zoom
        note="dep_n / flights by window; blank when metrics are missing or there are no flights."
      />
    </div>
  )
}
