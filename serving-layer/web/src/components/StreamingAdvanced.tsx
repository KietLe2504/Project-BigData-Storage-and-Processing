import { lazy, Suspense } from 'react'
import { Chart, axis, type Option } from './Chart'
import * as advanced from './AdvancedCharts'
import { COLORS, fmt, num, type Dataset, type Meta, type Row } from '../data'
import type { Update } from './DataTable'
const RouteMap = lazy(() => import('./RouteMap'))

type Distribution = {
  complete?: boolean
  available_groups?: number
  expected_groups?: number
  statistics?: Row[]
  bins?: Row[]
  below_range?: number
  above_range?: number
}
export function StreamingDistribution({
  data,
  params,
  update,
}: {
  data: Dataset
  params: URLSearchParams
  update: Update
}) {
  const selected = (data.profile?.distribution || {}) as Distribution
  const carriers = (data.profile?.carrier_distribution || {}) as Distribution
  const mode = params.get('stream_distribution_group') === 'carrier' ? 'carrier' : 'selection'
  const distribution = mode === 'carrier' ? carriers : selected
  const statistics = (distribution.statistics || [])
    .filter((r) => Number(r.n) >= 20)
    .sort((a, b) => Number(b.n) - Number(a.n))
    .slice(0, 8)
  const chosen = new Set(statistics.map((r) => r.group))
  const hist = advanced.histogram(selected.bins || [])
  const violinRows = (distribution.bins || [])
    .filter((r) => chosen.has(r.group))
    .map((r) => ({ ...r, carrier: r.group }))
  const box: Option = {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    xAxis: {
      type: 'category',
      data: statistics.map((r) => r.group),
      axisLabel: { hideOverlap: true },
    },
    yAxis: axis('Departure delay · min'),
    series: [
      {
        type: 'boxplot',
        name: 'Min · Q1 · Median · Q3 · Max',
        data: statistics.map((r) => [r.min, r.q1, r.median, r.q3, r.max]),
        itemStyle: { color: '#24375a', borderColor: COLORS[0] },
      },
    ],
  }
  return (
    <>
      <div className="panel stream-distribution-summary">
        <p className="eyebrow">OBSERVED DELAY DISTRIBUTION</p>
        <h2>Explore Flight-Level Variation</h2>
        <div className="field">
          <label htmlFor="stream-distribution-group">Box Plot &amp; Violin groups</label>
          <select
            id="stream-distribution-group"
            value={mode}
            onChange={(e) => update({ stream_distribution_group: e.target.value })}
          >
            <option value="selection">Current KPI filters</option>
            <option value="carrier">Compare airlines in this window</option>
          </select>
        </div>
        <p>
          Statistics use valid departure delays from the latest observation per flight_key in each
          window/group. Quartiles use actual values; Histogram and Violin use 5-minute bins.
        </p>
        <p className="muted">
          Distribution under KPI filters: {fmt(selected.available_groups)} /{' '}
          {fmt(selected.expected_groups)} groups with M4 supplements. Tails outside [−60,240):{' '}
          {fmt(selected.below_range)} samples below −60 min · {fmt(selected.above_range)} samples
          ≥240 min.
        </p>
        {(selected.statistics || []).some(
          (r) => r.provenance === 'retained_kafka_kpi_reconciled',
        ) && (
          <p className="method-note">
            Older-window distributions are recomputed from observations retained in Kafka and
            reconciled with KPIs. This is Kafka profiling, not an exact restoration of the original
            Spark state; watermarks/late events may change the observation set.
          </p>
        )}
        {!selected.complete && (
          <p className="notice">
            Older windows lack complete delay distributions. Box plots, medians and histograms are
            not inferred from averages; supplements are produced when M4 processes observations.
          </p>
        )}
      </div>
      <div className="chart-grid">
        {selected.complete && hist.rows.length ? (
          <Chart
            title="Histogram departure delay"
            kicker="5-MINUTE BINS"
            option={hist.option}
            rows={hist.rows}
            height={390}
            note="Current KPI filters/aggregation scope; bins [a,a+5). Display range −60 to below 240 minutes; tail counts are listed above. Multiple windows are not added together."
          />
        ) : (
          <Unavailable
            title="Histogram departure delay"
            text="Not enough valid delay bins in the selected window."
          />
        )}
        {statistics.length ? (
          <Chart
            title="Box Plot departure delay"
            kicker="EXACT WINDOW QUARTILES"
            option={box}
            rows={statistics}
            height={390}
            note="Selected distribution groups; airline mode uses the entire source/pipeline within this window, up to 8 groups with ≥20 samples. Q1/median/Q3 use R-7 linear interpolation; whiskers are min/max including tails, not Tukey 1.5 IQR."
          />
        ) : (
          <Unavailable
            title="Box Plot departure delay"
            text="No group has 20 valid delay samples with supplemental statistics in this window. Choose another window; repeated observations are not pooled into unique flights."
          />
        )}
      </div>
      {violinRows.length ? (
        <Chart
          title="Violin — Delay Distribution Shape"
          kicker="APPROXIMATE DENSITY"
          option={advanced.violin(violinRows)}
          rows={statistics}
          height={420}
          note="Up to 5 groups with ≥20 samples: approximate KDE from 5-minute bin centers, Gaussian bandwidth 10 minutes, range −60…240 minutes. Width is normalized per group and does not indicate flight counts; out-of-range tails are not drawn. See Box Plot/table for exact quartiles."
        />
      ) : (
        <Unavailable
          title="Violin — Delay Distribution Shape"
          text="Requires at least 20 valid samples per group and a histogram supplement. For smaller samples, use the three severity groups and data table below."
        />
      )}
    </>
  )
}

export function Unavailable({ title, text }: { title: string; text: string }) {
  return (
    <section className="panel chart-panel stream-empty">
      <h2>{title}</h2>
      <p className="notice">{text}</p>
    </section>
  )
}

export function ObservationCalendar({ daily }: { daily: Row[] }) {
  const latestYear = String(daily.at(-1)?.period || '').slice(0, 4)
  if (!latestYear)
    return (
      <Unavailable title="Observation Calendar Heatmap" text="No matching observation dates." />
    )
  const rows = daily.filter((r) => String(r.period).startsWith(latestYear))
  const option: Option = {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    calendar: {
      range: latestYear,
      top: 45,
      left: 55,
      right: 22,
      bottom: 65,
      cellSize: ['auto', 16],
      yearLabel: { show: true, color: '#edf2ff' },
      dayLabel: { firstDay: 1, color: '#a4b3ce' },
      monthLabel: { color: '#a4b3ce' },
      itemStyle: { color: '#152138', borderColor: '#090e1c', borderWidth: 3 },
    },
    visualMap: {
      min: 0,
      max: Math.max(1, ...rows.map((r) => Number(r.windows))),
      orient: 'horizontal',
      bottom: 0,
      left: 'center',
      inRange: { color: ['#20334f', '#4ed8bb', '#879dff'] },
      textStyle: { color: '#a4b3ce' },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        name: 'Windows with data',
        data: rows.map((r) => [r.period, r.windows]),
      },
    ],
  }
  return (
    <Chart
      title="Observation Calendar Heatmap"
      kicker="OBSERVATION COVERAGE"
      option={option}
      rows={rows}
      height={300}
      note={`Year ${latestYear}, within the query scope; color = windows with data per UTC day. Days without collection remain blank, not zero-flight days. API coverage does not establish aviation seasonality.`}
    />
  )
}

export function CarrierRiver({ rows }: { rows: Row[] }) {
  const windows = [
    ...new Map(rows.map((r) => [String(r.period), String(r.window_end)])).entries(),
  ].sort()
  // A river may only connect contiguous observed windows. Never bridge the 12-hour polling gaps.
  let longest: string[] = [],
    run: string[] = []
  for (let i = 0; i < windows.length; i++) {
    run = i && windows[i - 1][1] === windows[i][0] ? [...run, windows[i][0]] : [windows[i][0]]
    if (run.length >= longest.length) longest = run
  }
  if (longest.length < 2)
    return (
      <Unavailable
        title="Airline Traffic ThemeRiver"
        text="Requires at least two consecutive windows with airline data. Twelve-hour API collection gaps are not bridged."
      />
    )
  const selected = rows.filter((r) => longest.includes(String(r.period)))
  const weights = new Map<string, number>()
  selected.forEach((r) =>
    weights.set(String(r.carrier), (weights.get(String(r.carrier)) || 0) + Number(r.flights)),
  )
  const top = [...weights]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([c]) => c)
  const names = [...top, ...(weights.size > 5 ? ['Other airlines'] : [])]
  const points = longest.flatMap((period) =>
    names.map((name) => [
      period,
      selected
        .filter(
          (r) =>
            String(r.period) === period &&
            (name === 'Other airlines' ? !top.includes(String(r.carrier)) : r.carrier === name),
        )
        .reduce((s, r) => s + Number(r.flights), 0),
      name,
    ]),
  )
  const option: Option = {
    useUTC: true,
    legend: { data: names, bottom: 0, type: 'scroll', textStyle: { color: '#a4b3ce' } },
    tooltip: { trigger: 'axis' },
    singleAxis: {
      type: 'time',
      top: 40,
      bottom: 55,
      left: 35,
      right: 35,
      axisLabel: {
        color: '#a4b3ce',
        hideOverlap: true,
        formatter: (v: number) => new Date(v).toISOString().slice(11, 16),
      },
    },
    series: [
      {
        type: 'themeRiver',
        coordinateSystem: 'singleAxis',
        data: points,
        label: { show: false },
        emphasis: { focus: 'series' },
      },
    ],
  }
  return (
    <Chart
      title="Airline Traffic ThemeRiver"
      kicker="CONTIGUOUS OBSERVATION WINDOWS"
      option={option}
      rows={selected}
      height={400}
      note={`Longest consecutive observation segment in range: ${longest[0]} → ${windows.find(([s]) => s === longest.at(-1))?.[1]}. Up to 5 airlines + Other. A flight may appear in multiple windows; these are not unique flights over time.`}
    />
  )
}

function radar(rows: Row[]): Option {
  return {
    tooltip: { trigger: 'item' },
    radar: {
      radius: '65%',
      indicator: [
        'On time',
        'Not cancelled',
        'Valid delay samples',
        'Below 15 min',
        'Below 60 min',
      ].map((name) => ({ name, max: 100 })),
      axisName: { color: '#c6d0e7' },
      splitArea: { areaStyle: { color: ['#152138', '#19263c'] } },
    },
    series: [
      {
        type: 'radar',
        data: rows.map((r) => ({
          name: r.carrier,
          value: [
            Number(r.on_time) / Number(r.dep_n),
            1 - Number(r.cancelled) / Number(r.flights),
            Number(r.dep_n) / Number(r.flights),
            1 - Number(r.delayed15) / Number(r.dep_n),
            1 - Number(r.delayed60) / Number(r.dep_n),
          ].map((x) => x * 100),
          areaStyle: { opacity: 0.12 },
        })),
      },
    ],
  }
}
function parallel(rows: Row[]): Option {
  const fields = [
    'flights',
    'avg_dep_delay_pos',
    'delay15_rate',
    'cancel_rate',
    'delay_coverage_rate',
  ]
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    parallel: { left: 45, right: 45, top: 65, bottom: 40 },
    parallelAxis: fields.map((_, i) => ({
      dim: i,
      name: [
        'Flights',
        'Mean positive delay · min',
        'Delay ≥15 min · %',
        'Cancelled · %',
        'Delay coverage · %',
      ][i],
      ...(i > 1 ? { min: 0, max: 100 } : {}),
      axisLabel: { color: '#a4b3ce' },
      nameTextStyle: { color: '#c6d0e7' },
    })),
    series: [
      {
        type: 'parallel',
        lineStyle: { color: COLORS[0], opacity: 0.5, width: 2 },
        emphasis: { lineStyle: { width: 4, opacity: 1 } },
        data: rows.map((r) => ({
          name: r.origin,
          value: fields.map((f, i) => Number(r[f]) * (i > 1 ? 100 : 1)),
        })),
      },
    ],
  }
}

const catalog = [
  [
    'Arc / Flight Route Map · 3D Hexagon',
    'Geography & Hierarchy / Routes',
    'Airport coordinates, weighted by departures + arrivals; not aircraft GPS.',
  ],
  [
    'Heatmap · Calendar Heatmap',
    'Time & Seasonality / Airlines / Routes',
    'Observed windows and traffic; gaps remain blank.',
  ],
  [
    'Treemap · Bubble · Bar',
    'Airlines / Departure Airports',
    'Same window and corresponding scope; rates use valid denominators.',
  ],
  [
    'Sankey · Chord · Network Graph',
    'Routes / Advanced Analytics',
    'Origin_dest flows; limited subsets are labeled.',
  ],
  [
    'Sunburst',
    'Geography & Hierarchy',
    'State → origin airport → airline, without adding multiple scopes.',
  ],
  [
    'ThemeRiver / Streamgraph',
    'Airlines',
    'Only consecutive windows are connected; collection gaps are not filled.',
  ],
  [
    'Radar · Parallel Coordinates',
    'Performance Comparison',
    'Normalized rate KPIs / separate unit axes; only groups with valid denominators.',
  ],
  [
    'Histogram · Box Plot · Violin',
    'Delay Distribution',
    'M4 supplement: 5-minute bins, actual quartiles, approximate density; ≥20 samples/airline for Box/Violin.',
  ],
  [
    'Waterfall · Gauge',
    'Quality & Operations',
    'Flights with/without delay, delay coverage and project request budget.',
  ],
  [
    'Line · Area · Stacked · KPI · Table',
    'Overview / Delay Distribution',
    'Window-based observations; not a total of unique physical flights across windows.',
  ],
  [
    'Pipeline Graph',
    'Quality & Operations',
    'Architecture flow diagram; see the M3 status bar for actual source status.',
  ],
  [
    'Storage Timeline / Compression · CPU / RAM / Kafka throughput',
    'Historical Advanced Analytics → Storage & Monitoring',
    'Streaming has no raw/clean byte counts or CPU/RAM/Kafka exporter; measurements are not fabricated. Historical views have actual M2/HDFS bytes and MongoDB measurements.',
  ],
]

export function StreamingAdvanced({
  data,
  meta,
  params,
  update,
}: {
  data: Dataset
  meta: Meta
  params: URLSearchParams
  update: Update
}) {
  const view = params.get('stream_advanced') || 'geography'
  const routes = (data.comparison as Row[])
    .slice()
    .sort((a, b) => Number(b.flights) - Number(a.flights))
  const weights = new Map<string, number>()
  routes.forEach((r) =>
    [r.origin, r.dest].forEach((code) =>
      weights.set(String(code), (weights.get(String(code)) || 0) + Number(r.flights)),
    ),
  )
  const networkAirports = new Set(
    [...weights]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([c]) => c),
  )
  const networkRows = routes
    .filter((r) => networkAirports.has(String(r.origin)) && networkAirports.has(String(r.dest)))
    .slice(0, 80)
  const carriers = (data.rankings?.carrier || [])
    .filter(
      (r) =>
        Number(r.dep_n) > 0 &&
        ['on_time', 'cancelled', 'delayed15', 'delayed60'].every((k) => num(r[k]) !== null),
    )
    .sort((a, b) => Number(b.flights) - Number(a.flights))
    .slice(0, 3)
  const airports = (data.rankings?.origin || [])
    .filter((r) =>
      ['flights', 'avg_dep_delay_pos', 'delay15_rate', 'cancel_rate', 'delay_coverage_rate'].every(
        (k) => num(r[k]) !== null,
      ),
    )
    .sort((a, b) => Number(b.flights) - Number(a.flights))
    .slice(0, 20)
  const hierarchy = (data.profile?.hierarchy || []) as Row[]
  const t = data.totals as Row
  const budgetMatches =
    data.ingestion?.source === meta.source &&
    (!data.ingestion?.pipeline || data.ingestion.pipeline === meta.pipeline)
  const n = Number(t.flights),
    valid = Number(t.dep_n),
    coverage = num(t.delay_coverage_rate)
  return (
    <>
      <div className="panel stream-advanced-heading">
        <div>
          <p className="eyebrow">STREAMING VISUAL INTELLIGENCE</p>
          <h2>Advanced Observation Analytics</h2>
          <p className="muted">
            Chart families from the PDF; Streaming is independent of historical BTS data.
          </p>
        </div>
        <div className="field">
          <label htmlFor="stream-advanced-view">Advanced Streaming view</label>
          <select
            id="stream-advanced-view"
            value={view}
            onChange={(e) => update({ stream_advanced: e.target.value })}
          >
            {[
              ['geography', 'Geography & Hierarchy'],
              ['compare', 'Performance Comparison'],
              ['network', 'Network'],
              ['quality', 'Quality & Operations'],
            ].map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="method-note">
        Geography, airline, airport and network views use the entire source/pipeline reference scope
        for the selected window. Coverage/Waterfall use the current KPI filters.
      </p>
      {view === 'geography' && (
        <>
          <Suspense fallback={<div className="skeleton chart-skeleton" />}>
            <RouteMap edges={data.map_edges as Row[]} nodes={data.map_nodes as Row[]} />
          </Suspense>
          {hierarchy.length ? (
            <Chart
              title="State → Airport → Airline Sunburst"
              kicker="TRAFFIC HIERARCHY"
              option={advanced.sunburst(advanced.hierarchy(hierarchy))}
              rows={hierarchy}
              height={470}
              note="Uses only carrier_origin scope within one window. Top 8 states, 5 airports/state and 4 airlines/airport; smaller groups are labeled and combined to preserve totals. Missing state codes are explicit, not forced into a US state."
            />
          ) : (
            <Unavailable
              title="State → Airport → Airline Sunburst"
              text="No carrier_origin scope is available for the hierarchy."
            />
          )}
        </>
      )}
      {view === 'compare' && (
        <div className="chart-grid">
          {carriers.length ? (
            <Chart
              title="Airline Performance Radar"
              kicker="NORMALIZED DEPARTURE KPI"
              option={radar(carriers)}
              rows={carriers}
              height={430}
              note="Up to 3 busiest airlines with complete metrics; five 0–100% rates, higher values point outward. On-time/low-delay metrics use dep_n; non-cancellation/coverage use flights. Not an airline safety rating."
            />
          ) : (
            <Unavailable
              title="Airline Performance Radar"
              text="No airline has complete metrics with valid denominators."
            />
          )}
          {airports.length ? (
            <Chart
              title="Departure Airport Parallel Coordinates"
              kicker="MULTIVARIATE COMPARISON"
              option={parallel(airports)}
              rows={airports}
              height={430}
              note="Up to 20 airports with all 5 metrics. Flights and minutes have separate units; three rate axes use 0–100%. The alternative table retains original values."
            />
          ) : (
            <Unavailable
              title="Departure Airport Parallel Coordinates"
              text="No airport has all required valid metrics."
            />
          )}
        </div>
      )}
      {view === 'network' && (
        <div className="chart-grid">
          {routes.length ? (
            <>
              <Chart
                title="Chord — Airport Traffic Connections"
                kicker="AIRPORT CONNECTIONS"
                option={advanced.network(routes, true)}
                rows={networkRows}
                height={460}
                note="12 airports with the most endpoint movements; up to 80 routes between them. Link width reflects flights, not aircraft positions or flights currently airborne."
              />
              <Chart
                title="Observed Route Network Graph"
                kicker="DIRECTED ROUTE NETWORK"
                option={advanced.network(routes)}
                rows={networkRows}
                height={460}
                note="Same subset as Chord: 12 airports and up to 80 routes. Arrows indicate origin → destination; node size reflects endpoint movements within the subset."
              />
            </>
          ) : (
            <Unavailable title="Network" text="No origin_dest routes in the selected window." />
          )}
        </div>
      )}
      {view === 'quality' && (
        <>
          <div className="chart-grid">
            {coverage !== null ? (
              <Chart
                title="Departure Delay Coverage Gauge"
                kicker="OBSERVATION COMPLETENESS"
                option={gauge(coverage, 'Valid delay samples')}
                rows={[{ flights: n, dep_n: valid, delay_coverage_rate: coverage }]}
                height={330}
                note="dep_n / flights under KPI filters, not the on-time flight rate."
              />
            ) : (
              <Unavailable
                title="Departure Delay Coverage Gauge"
                text="No valid denominator available."
              />
            )}
            {budgetMatches &&
            data.ingestion?.session_request_budget &&
            num(data.ingestion.requests_used) !== null ? (
              <Chart
                title="Project Request Budget Gauge"
                kicker="PROJECT API BUDGET"
                option={gauge(
                  Number(data.ingestion.requests_used) /
                    Number(data.ingestion.session_request_budget),
                  'Budget used',
                )}
                rows={[
                  {
                    requests_used: data.ingestion.requests_used,
                    request_limit: data.ingestion.session_request_budget,
                    budget_period: data.ingestion.budget_period,
                  },
                ]}
                height={330}
                note="M3 project/session counter, not the remaining AviationStack account quota. Refreshing the dashboard does not call the provider."
              />
            ) : (
              <Unavailable
                title="Project Request Budget Gauge"
                text="No M3 budget telemetry matches the selected source/pipeline."
              />
            )}
          </div>
          {coverage !== null &&
            n > 0 &&
            num(t.on_time) !== null &&
            num(t.delayed15) !== null &&
            num(t.delayed60) !== null && (
              <div className="chart-grid">
                <Chart
                  title="Delay Sample Coverage Waterfall"
                  kicker="WINDOW SAMPLE RECONCILIATION"
                  option={{
                    tooltip: { trigger: 'axis' },
                    legend: { show: false },
                    xAxis: {
                      type: 'category',
                      data: ['Observed flights', 'Missing valid delay', 'Valid delay samples'],
                    },
                    yAxis: axis('Flights / window'),
                    series: [
                      {
                        type: 'bar',
                        stack: 'total',
                        silent: true,
                        itemStyle: { color: 'transparent' },
                        data: [0, valid, 0],
                      },
                      {
                        type: 'bar',
                        stack: 'total',
                        name: 'Sample',
                        data: [
                          { value: n, itemStyle: { color: COLORS[0] } },
                          { value: n - valid, itemStyle: { color: COLORS[3] } },
                          { value: valid, itemStyle: { color: COLORS[1] } },
                        ],
                      },
                    ],
                  }}
                  rows={[{ flights: n, missing_delay: n - valid, dep_n: valid }]}
                  height={380}
                  note="flights − missing valid delay = dep_n. This reconciles coverage within one window, not records removed by ETL; flights with missing delay remain observed flights."
                />
                <Chart
                  title="Observation Quality Sankey"
                  kicker="OBSERVED SAMPLE FLOW"
                  option={sampleSankey(n, valid, t)}
                  rows={[t]}
                  height={380}
                  note="Splits observed flights into with/without delay; valid samples are then split into non-overlapping <15, 15–59, ≥60 minute groups. Cancellation/diversion are separate statuses, not part of the delay flow."
                />
              </div>
            )}
          <section className="panel stream-pipeline">
            <p className="eyebrow">PIPELINE ARCHITECTURE</p>
            <h2>Streaming Data Flow</h2>
            <ol>
              {[
                'AviationStack · M3 fetches snapshots',
                'Kafka · stores observation events',
                'Spark M4 · deduplication and window KPIs',
                'MongoDB · revisions and delay distributions',
                'FastAPI → React · queries and visualization',
              ].map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ol>
            <p className="muted">
              This is an architecture diagram; green does not confirm that every service is healthy.
              See the source bar/Settings for current collection status and next poll.
            </p>
          </section>
        </>
      )}
      {view === 'catalog' && (
        <section className="panel">
          <h2>PDF Charts in Streaming</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Chart family</th>
                  <th>Location</th>
                  <th>Data &amp; Limitations</th>
                </tr>
              </thead>
              <tbody>
                {catalog.map(([name, location, note]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{location}</td>
                    <td>{note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notice">
            The PDF is a design proposal. Only pipeline-backed values are displayed; PDF example
            numbers are not copied into the dashboard.{' '}
            <a href="/visualizations?view=system">View Historical Storage &amp; Monitoring</a>.
          </p>
        </section>
      )}
    </>
  )
}
function gauge(fraction: number, name: string): Option {
  return {
    legend: { show: false },
    series: [
      {
        type: 'gauge',
        min: 0,
        max: 100,
        startAngle: 200,
        endAngle: -20,
        progress: { show: true, width: 14, itemStyle: { color: COLORS[1] } },
        axisLine: { lineStyle: { width: 14, color: [[1, '#243550']] } },
        axisTick: { show: false },
        splitLine: { length: 8, lineStyle: { color: '#a4b3ce' } },
        axisLabel: { color: '#a4b3ce' },
        pointer: { length: '55%', itemStyle: { color: COLORS[0] } },
        detail: { formatter: '{value}%', fontSize: 24, color: '#edf2ff', offsetCenter: [0, '65%'] },
        title: { color: '#c6d0e7', fontSize: 12, offsetCenter: [0, '90%'] },
        data: [{ value: Math.round(fraction * 1000) / 10, name }],
      },
    ],
  }
}
function sampleSankey(n: number, valid: number, t: Row): Option {
  const links = [
    { source: 'Observed flights', target: 'Missing valid delay', value: n - valid },
    { source: 'Observed flights', target: 'Valid delay samples', value: valid },
    { source: 'Valid delay samples', target: '<15 min', value: Number(t.on_time) },
    {
      source: 'Valid delay samples',
      target: '15–59 min',
      value: Number(t.delayed15) - Number(t.delayed60),
    },
    { source: 'Valid delay samples', target: '≥60 min', value: Number(t.delayed60) },
  ].filter((r) => r.value > 0)
  const names = [...new Set(links.flatMap((r) => [r.source, r.target]))]
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'sankey',
        left: 15,
        right: 130,
        top: 30,
        bottom: 30,
        label: { color: '#edf2ff' },
        data: names.map((name) => ({ name })),
        links,
        lineStyle: { color: 'gradient', opacity: 0.4 },
      },
    ],
  }
}
