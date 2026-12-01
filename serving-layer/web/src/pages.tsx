import { lazy, Suspense, useEffect, useState, useId } from 'react'
import { Play, Pause, ArrowUpRight, Buildings, AirplaneTilt } from '@phosphor-icons/react'
import { Chart, axis, bars, donut, line, sankey, type Option } from './components/Chart'
import { Button } from './components/ui/button'
import { StreamingVisuals } from './components/StreamingVisuals'
import { DimensionPicker, selectDimensions } from './components/DimensionPicker'
import type { Update } from './components/DataTable'
import { COLORS, fmt, num, LABELS, SCOPES, utc, type Dataset, type Row, type Meta } from './data'
const RouteMap = lazy(() => import('./components/RouteMap'))
export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: (string | [string, string])[]
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((item) => {
          const [v, name] = typeof item === 'string' ? [item, item] : item
          return (
            <option key={v} value={v}>
              {name}
            </option>
          )
        })}
      </select>
    </div>
  )
}
export function KPIs({
  totals,
  stream = false,
  directory = false,
  status = false,
}: {
  totals: Row
  stream?: boolean
  directory?: boolean
  status?: boolean
}) {
  const fields = stream
    ? ['flights', 'on_time', 'delayed15', 'cancelled', 'otp_departure']
    : directory
      ? ['departures', 'arrivals', 'connections', 'otp_operated']
      : status
        ? ['collections', 'documents', 'months', 'flights']
        : ['flights', 'otp_operated', 'delay15_rate', 'cancel_rate', 'avg_arr_delay_net']
  const labels: Record<string, string> = stream
    ? {
        flights: 'Observed flights / window',
        on_time: 'Delay under 15 min',
        delayed15: 'Delay ≥15 min',
        cancelled: 'Cancelled',
        otp_departure: 'On time / valid sample',
      }
    : {
        collections: 'Data tables',
        documents: 'Documents',
        months: 'Historical months',
        flights: 'Flights after cleaning',
      }
  return (
    <div className={'kpi-grid ' + (fields.length === 4 ? 'four' : '')}>
      {fields.map((key, i) => (
        <article
          className="kpi-card"
          style={{ '--card-accent': COLORS[i] } as React.CSSProperties}
          key={key}
        >
          <div className="kpi-top">
            <span>{labels[key] || LABELS[key] || key}</span>
            <span className="kpi-glyph" aria-hidden="true">
              <ArrowUpRight size={16} />
            </span>
          </div>
          <strong data-testid={'kpi-' + key}>{fmt(totals[key], key)}</strong>
          <span className="kpi-foot">
            {stream
              ? 'In the selected window'
              : key === 'avg_arr_delay_net'
                ? 'Minutes · includes negative delays'
                : 'Within data scope'}
          </span>
        </article>
      ))}
    </div>
  )
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty-state">
      <AirplaneTilt size={36} weight="duotone" />
      <h2>No matching data available</h2>
      <p>{children}</p>
    </div>
  )
}
export function Overview({ data }: { data: Dataset }) {
  const rows = data.series as Row[],
    t = data.totals as Row,
    valid = num(t.arr_n),
    ontime = num(t.on_time),
    late = num(t.delayed15),
    severe = num(t.delayed60)
  const mix =
    valid && ontime !== null && late !== null && severe !== null
      ? [ontime, late - severe, severe]
      : null
  return (
    <>
      <KPIs totals={t} />
      <div className="chart-grid wide-left">
        <Chart
          title="Monthly Traffic Pulse"
          kicker="TRAFFIC PULSE"
          option={line(rows, 'period', [['flights', 'Flights']])}
          rows={rows}
          note="Monthly BTS traffic within the selected scope."
          zoom
        />
        {mix ? (
          <Chart
            title="Arrival Breakdown"
            kicker="ARRIVAL MIX"
            option={donut(['On time / delay <15 min', 'Delay 15–59 min', 'Delay ≥60 min'], mix)}
            rows={[{ on_time: ontime, delay15_59: late! - severe!, delayed60: severe }]}
            note="Denominator: arr_n; excludes flights missing arrival times, cancellations and diversions."
          />
        ) : (
          <Empty>No valid arrival samples for this breakdown.</Empty>
        )}
      </div>
      <div className="chart-grid">
        <Chart
          title="On-Time Rate by Month"
          kicker="SERVICE QUALITY"
          option={line(
            rows,
            'period',
            [
              ['otp_operated', 'On time'],
              ['delay15_rate', 'Delay ≥15 min'],
            ],
            true,
          )}
          rows={rows}
          note="Rates use each month's counts and valid arrival sample."
          zoom
        />
        <Chart
          title="Monthly Delay Breakdown"
          kicker="MONTHLY COMPOSITION"
          option={{
            xAxis: {
              type: 'category',
              data: rows.map((r) => r.period),
              axisLabel: { hideOverlap: true },
            },
            yAxis: { ...axis('%'), max: 100 },
            series: [
              ['on_time', '<15 min'],
              ['middle', '15–59 min'],
              ['delayed60', '≥60 min'],
            ].map(([key, name]) => ({
              type: 'bar',
              name,
              stack: 'delay',
              data: rows.map((r) => {
                const n = num(r.arr_n)
                const value = key === 'middle' ? num(r.delayed15)! - num(r.delayed60)! : num(r[key])
                return n && value !== null ? (value / n) * 100 : null
              }),
            })),
          }}
          rows={rows}
          note="Three non-overlapping groups within valid arrival samples. Rates are not added across months."
        />
      </div>
    </>
  )
}
export function TimePage({ data, grain }: { data: Dataset; grain: string }) {
  const rows = data.series as Row[]
  if (grain === 'daily')
    return (
      <Chart
        title="Daily Flight Activity"
        kicker="DAILY RHYTHM"
        option={line(rows, 'period', [
          ['flights', 'Flights'],
          ['average7', '7-day average'],
        ])}
        rows={rows}
        height={430}
        zoom
        note="The moving average requires 7 complete calendar days. Missing days and unselected periods remain blank."
      />
    )
  if (grain === 'calendar')
    return (
      <Chart
        title="Calendar Heatmap"
        kicker="CALENDAR HEATMAP"
        height={600}
        option={{
          xAxis: { type: 'category', data: Array.from({ length: 12 }, (_, i) => i + 1) },
          yAxis: {
            type: 'category',
            data: Array.from({ length: 31 }, (_, i) => i + 1),
            inverse: true,
          },
          visualMap: {
            min: 0,
            max: 0.5,
            calculable: true,
            orient: 'horizontal',
            bottom: 0,
            left: 'center',
            inRange: { color: ['#1d424d', '#4ed8bb', '#f5bd6b', '#f58ba5'] },
            textStyle: { color: '#a4b3ce' },
          },
          tooltip: { trigger: 'item', renderMode: 'richText' },
          series: [
            {
              type: 'heatmap',
              data: rows.map((r) => [Number(r.month) - 1, Number(r.day) - 1, r.delay15_rate]),
              itemStyle: { borderWidth: 3, borderColor: '#111b2d' },
            },
          ],
        }}
        rows={rows}
        note="Each cell is a day/month KPI pooled across the full snapshot; year filters do not apply."
      />
    )
  const key = grain === 'hourly' ? 'dep_hour' : 'month'
  return (
    <div className="chart-grid">
      <Chart
        title={grain === 'hourly' ? '24-Hour Delay Clock' : 'Which Months Have More Delays?'}
        kicker="SEASONALITY"
        option={
          grain === 'hourly'
            ? {
                polar: { radius: '65%' },
                angleAxis: {
                  type: 'category',
                  data: rows.map((r) => String(r.dep_hour) + 'h'),
                  startAngle: 90,
                  clockwise: true,
                },
                radiusAxis: {
                  type: 'value',
                  axisLabel: { color: '#a4b3ce' },
                  splitLine: { lineStyle: { color: '#2b3b57' } },
                },
                series: [
                  {
                    type: 'line',
                    coordinateSystem: 'polar',
                    data: rows.map((r) => Number(r.delay15_rate) * 100),
                    areaStyle: { opacity: 0.15 },
                    name: 'Delayed (%)',
                  },
                ],
              }
            : bars(rows, key, 'delay15_rate')
        }
        rows={rows}
        note="Data is pooled across years in the full snapshot. Rates use valid arrival samples."
      />
      <Chart
        title={grain === 'hourly' ? 'Traffic by Departure Hour' : 'Traffic by Calendar Month'}
        kicker="TRAFFIC VOLUME"
        option={bars(rows, key, 'flights')}
        rows={rows}
        note="BTS scheduled departure hours; aggregated across the full period."
      />
    </div>
  )
}
function bubble(rows: Row[], dimension: string, all: Row[] = rows): Option {
  const maxX = Math.max(1, ...all.map((r) => Number(r.flights) || 0)),
    maxY = Math.max(1, ...all.map((r) => Number(r.delay15_rate) * 100 || 0))
  return {
    xAxis: { ...axis('Flights'), max: maxX * 1.1 },
    yAxis: { ...axis('Delayed (%)'), max: maxY * 1.1 },
    tooltip: { trigger: 'item', renderMode: 'richText' },
    series: [
      {
        type: 'scatter',
        data: rows.map((r) => ({
          name: r[dimension],
          value: [r.flights, Number(r.delay15_rate) * 100, r[dimension]],
        })),
        symbolSize: (v: number[]) => 10 + 42 * Math.sqrt(v[0] / maxX),
        itemStyle: { opacity: 0.8 },
        label: { show: rows.length < 35, formatter: '{b}', position: 'top', color: '#cbd5eb' },
      },
    ],
  }
}
export function Ranking({
  data,
  dimension,
  metric,
  params,
  update,
}: {
  data: Dataset
  dimension: string
  metric: string
  params: URLSearchParams
  update: Update
}) {
  const tab = params.get('tab') || 'rank',
    rows = data.series as Row[],
    yearly = data.yearly as Row[],
    years = [...new Set(yearly.map((r) => String(r.year)))].sort()
  const [playing, setPlaying] = useState(false)
  const selectedYear = params.get('year_frame') || years[0] || ''
  const eligible = [...new Set(rows.map((r) => r[dimension]))].filter((d) =>
    years.every((y) => yearly.some((r) => r[dimension] === d && String(r.year) === y)),
  )
  const all = yearly.filter((r) => eligible.includes(r[dimension])),
    current = all.filter((r) => String(r.year) === selectedYear)
  useEffect(() => {
    if (
      !playing ||
      tab !== 'year' ||
      years.length < 2 ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const timer = setInterval(() => {
      if (!document.hidden) {
        const i = years.indexOf(selectedYear)
        update({ year_frame: years[(i + 1) % years.length] })
      }
    }, 1800)
    return () => clearInterval(timer)
  }, [playing, tab, years.join(','), selectedYear, update])
  return (
    <>
      <KPIs totals={data.totals as Row} />
      <Tabs
        value={tab}
        options={[
          ['rank', 'Ranking'],
          ['compare', 'Scale & Performance'],
          ['share', 'Traffic Share'],
          ['year', 'Trends by Year'],
        ]}
        onChange={(v) => {
          setPlaying(false)
          update({ tab: v })
        }}
      />
      {tab === 'rank' ? (
        <Chart
          title="Compare Leading Groups"
          kicker="PERFORMANCE RANKING"
          option={bars(rows, dimension, metric, true)}
          rows={rows}
          height={Math.max(340, Math.min(650, rows.length * 27 + 80))}
          note={`Up to 20 groups by ${LABELS[metric] || metric}. Rates are recalculated from counts.`}
        />
      ) : tab === 'compare' ? (
        <Chart
          title="Does More Traffic Mean More Delay?"
          kicker="VOLUME × DELAY"
          option={bubble(data.comparison as Row[], dimension)}
          rows={data.comparison as Row[]}
          height={460}
          note="Bubble area reflects flight counts; the vertical axis is the delay ≥15 min rate."
        />
      ) : tab === 'share' ? (
        <Chart
          title="Traffic Share"
          kicker="TRAFFIC SHARE"
          option={{
            tooltip: { trigger: 'item', renderMode: 'richText' },
            series: [
              {
                type: 'treemap',
                roam: false,
                breadcrumb: { show: false },
                data: (data.share as Row[]).map((r) => ({ name: r[dimension], value: r.flights })),
                label: { color: '#101729', fontSize: 14 },
                itemStyle: { borderColor: '#111b2d', borderWidth: 3, gapWidth: 3 },
              },
            ],
          }}
          rows={data.share as Row[]}
          height={430}
          note="Area reflects flight counts; groups outside the top 15 are combined as Other."
        />
      ) : (
        <>
          <div className="inline-controls">
            <Select
              label="Selected year"
              value={selectedYear}
              options={years}
              onChange={(v) => update({ year_frame: v })}
            />
            <Button
              aria-pressed={playing}
              disabled={years.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches}
              onClick={() => setPlaying(!playing)}
            >
              {playing ? <Pause /> : <Play />}
              {playing ? 'Stop' : 'Play'}
            </Button>
          </div>
          <Chart
            title={'Performance by Year · ' + selectedYear}
            kicker="YEAR-BY-YEAR"
            option={bubble(current, dimension, all)}
            rows={current}
            height={460}
            note="Axes stay fixed. Includes only groups observed in every year; missing groups are not filled with zero. Reduced motion uses a year selector."
          />
        </>
      )}
    </>
  )
}
export function Tabs({
  value,
  options,
  onChange,
}: {
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map(([v, name]) => (
        <button
          key={v}
          role="tab"
          aria-selected={value === v}
          tabIndex={value === v ? 0 : -1}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault()
              const i = options.findIndex((o) => o[0] === v),
                next =
                  options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length]
              onChange(next[0])
              ;(
                e.currentTarget.parentElement?.children[
                  (i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length
                ] as HTMLElement
              )?.focus()
            }
          }}
          onClick={() => onChange(v)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
export function RoutesPage({
  data,
  params,
  update,
}: {
  data: Dataset
  params: URLSearchParams
  update: Update
}) {
  const tab = params.get('tab') || 'map',
    rows = data.series as Row[]
  return (
    <>
      <KPIs totals={data.totals as Row} />
      <Tabs
        value={tab}
        options={[
          ['map', 'Air Network Map'],
          ['flow', 'Route Flows'],
          ['volume', 'Route Traffic'],
          ['risk', 'Traffic & Delay'],
        ]}
        onChange={(v) => update({ tab: v })}
      />
      {tab === 'map' ? (
        <Suspense fallback={<div className="skeleton chart-skeleton" />}>
          <RouteMap
            edges={data.map_edges as Row[]}
            nodes={data.map_nodes as Row[]}
            metric={params.get('metric') || 'delay15_rate'}
            onSelect={(r) =>
              update(
                r.code
                  ? { origin: String(r.code) }
                  : { origin: String(r.origin), dest: String(r.dest) },
              )
            }
          />
        </Suspense>
      ) : tab === 'flow' ? (
        <Chart
          title="Flight Flows between Airports"
          kicker="AIRPORT FLOWS"
          option={sankey(rows)}
          rows={rows}
          height={500}
          note="Top 20 routes by traffic; origin and destination airports are distinguished."
        />
      ) : tab === 'volume' ? (
        <Chart
          title="Busiest Routes"
          kicker="ROUTE VOLUME"
          option={bars(
            rows.slice(0, 20).map((r) => ({ ...r, route: r.origin + ' → ' + r.dest })),
            'route',
            'flights',
            true,
          )}
          rows={rows}
          height={560}
          note="Directed routes; flights within the selected year/filters."
        />
      ) : (
        <Chart
          title="Route Traffic & Delay"
          kicker="ROUTE PERFORMANCE"
          option={bubble(
            rows.map((r) => ({ ...r, route: r.origin + ' → ' + r.dest })),
            'route',
          )}
          rows={rows}
          height={460}
          note="Each point is a directed route; rates use valid arrival samples."
        />
      )}
    </>
  )
}
export function DirectoryPage({
  data,
  params,
  update,
}: {
  data: Dataset
  params: URLSearchParams
  update: Update
}) {
  const p = data.profile as Row,
    kind = params.get('kind') || 'carriers',
    details = data.details as Row,
    series = data.series as Row[]
  if (!Object.keys(p).length)
    return <Empty>No matching profiles. Clear the search or choose another year.</Empty>
  return (
    <>
      <div className="profile-panel panel">
        <div className="profile-icon">
          {kind === 'carriers' ? <AirplaneTilt size={30} /> : <Buildings size={30} />}
        </div>
        <div>
          <p className="eyebrow">{String(p.code)}</p>
          <h2>{String(p.name || p.code)}</h2>
          <p className="muted">
            {String(p.city || 'Observed data in the BTS snapshot')}
            {p.state ? ' · ' + p.state : ''}
          </p>
        </div>
        <span className="badge">BTS · Historical</span>
      </div>
      <KPIs totals={data.totals as Row} directory={kind === 'airports'} />
      {kind === 'carriers' ? (
        <div className="chart-grid">
          <Chart
            title="Monthly Airline Traffic"
            kicker="AIRLINE PROFILE"
            option={line(
              series.map((r) => ({
                ...r,
                period: String(r.year) + '-' + String(r.month).padStart(2, '0'),
              })),
              'period',
              [['flights', 'Flights']],
            )}
            rows={series}
            note="Months with data within the selected years; missing months are not fabricated."
            zoom
          />
          {Array.isArray(details.destinations) && details.destinations.length > 0 ? (
            <Chart
              title="Airline Destinations"
              kicker="AIRLINE DESTINATIONS"
              option={bars((details.destinations as Row[]).slice(0, 12), 'dest', 'flights', true)}
              rows={details.destinations as Row[]}
              note="From the airline–route supplement matched to the M2 snapshot."
            />
          ) : (
            <Empty>No airline–route supplement is available for this snapshot.</Empty>
          )}
        </div>
      ) : (
        <>
          <Suspense fallback={<div className="skeleton chart-skeleton" />}>
            <RouteMap
              edges={data.map_edges as Row[]}
              nodes={data.map_nodes as Row[]}
              onSelect={(r) => {
                if (r.code) update({ code: String(r.code), peer: undefined })
                else update({ peer: String(r.origin === p.code ? r.dest : r.origin) })
              }}
            />
          </Suspense>
          <div className="inline-controls">
            <Select
              label="Connected airport"
              value={params.get('peer') || ''}
              options={[['', 'Select an airport…'], ...(data.options?.peer || [])]}
              onChange={(v) => update({ peer: v })}
            />
            <Select
              label="Direction"
              value={params.get('direction') || 'both'}
              options={[
                ['both', 'Both directions'],
                ['outbound', 'Outbound'],
                ['inbound', 'Inbound'],
              ]}
              onChange={(v) => update({ direction: v })}
            />
          </div>
          {params.get('peer') && (
            <div className="panel pair-panel">
              <h2>
                {String(p.code)} ↔ {params.get('peer')}
              </h2>
              <KPIs totals={(details.pair_totals || {}) as Row} />
              {Array.isArray(details.carriers) && details.carriers.length > 0 ? (
                <Chart
                  title="Airlines Serving the Airport Pair"
                  option={bars(details.carriers as Row[], 'carrier', 'flights', true)}
                  rows={details.carriers as Row[]}
                  note="Supplement data for the selected direction and year."
                />
              ) : (
                <p className="muted">No matching airline statistics for this pair/direction.</p>
              )}
            </div>
          )}
          <Chart
            title="Airport Connections"
            kicker="AIRPORT CONNECTIONS"
            option={bars(series.slice(0, 15), 'peer', 'flights', true)}
            rows={series}
            height={480}
            note="Connection traffic includes both directions; see inbound/outbound in the alternative table."
          />
        </>
      )}
    </>
  )
}
export function Distributions({ data }: { data: Dataset }) {
  const rows = data.series as Row[],
    labels = rows.map((r) =>
      ['year', 'month', 'day', 'carrier']
        .filter((k) => k in r)
        .map((k) => r[k])
        .join(' / '),
    )
  const values = rows.map((r) => [r.whisker_low, r.q1, r.median, r.q3, r.whisker_high])
  return (
    <>
      <Chart
        title="Delay Distribution by Group"
        kicker="DELAY DISTRIBUTION"
        option={{
          xAxis: {
            type: 'category',
            data: labels,
            axisLabel: { hideOverlap: true, rotate: rows.length > 12 ? 35 : 0 },
          },
          yAxis: axis('Minutes'),
          dataZoom: [{ type: 'inside' }, { type: 'slider', height: 12, bottom: 20 }],
          series: [
            {
              type: 'boxplot',
              data: values,
              itemStyle: { color: '#879dff45', borderColor: '#879dff' },
              markLine: {
                symbol: 'none',
                label: { formatter: '15 min' },
                lineStyle: { color: '#f5bd6b', type: 'dashed' },
                data: [{ yAxis: 15 }],
              },
            },
          ],
        }}
        rows={rows}
        height={440}
        zoom
        note="Each box is a separate M2 group. Quantiles are not averaged and synthetic flight points are not created."
      />
      <div className="chart-grid">
        <Chart
          title="Interquartile Range Q1–Q3"
          kicker="INTERQUARTILE RANGE"
          option={{
            xAxis: { type: 'category', data: labels, axisLabel: { hideOverlap: true } },
            yAxis: axis('Minutes'),
            series: [
              { type: 'line', name: 'Q1', data: rows.map((r) => r.q1), connectNulls: false },
              {
                type: 'line',
                name: 'Median',
                data: rows.map((r) => r.median),
                connectNulls: false,
              },
              { type: 'line', name: 'Q3', data: rows.map((r) => r.q3), connectNulls: false },
            ],
          }}
          rows={rows}
          note="Q1, median and Q3 are M2 statistics, not confidence intervals."
        />
        {rows.some((r) => r.n_out_high !== undefined) ? (
          <Chart
            title="Outliers & Sample Size"
            kicker="TUKEY OUTLIERS"
            option={{
              xAxis: { type: 'category', data: labels },
              yAxis: axis('Rate'),
              series: [
                {
                  type: 'bar',
                  name: 'Lower outliers',
                  data: rows.map((r) => (Number(r.n) ? Number(r.n_out_low) / Number(r.n) : null)),
                },
                {
                  type: 'bar',
                  name: 'Upper outliers',
                  data: rows.map((r) => (Number(r.n) ? Number(r.n_out_high) / Number(r.n) : null)),
                },
              ],
            }}
            rows={rows}
            note="Outliers use Tukey fences calculated by M2; missing values remain missing."
          />
        ) : (
          <Empty>This table has no outlier counts.</Empty>
        )}
      </div>
    </>
  )
}
function sourceStateLabel(
  state: string | undefined,
  overdue: boolean | undefined,
  reason?: string | null,
) {
  if (overdue) return 'Source collection overdue'
  if (state === 'quota_wait') return 'Monthly request limit reached · waiting'
  if (state === 'blocked') return 'Collection needs configuration / API review'
  if (state === 'paused') {
    if (reason === 'm4_unavailable') return 'Waiting for M4 readiness'
    if (reason === 'disabled') return 'Automatic collection paused'
    if (reason === 'connection_error') return 'Waiting for source / Kafka connection'
    return 'Collection paused · needs attention'
  }
  if (state === 'stopped') return 'Collection stopped'
  if (state === 'polling') return 'Calling API / publishing to Kafka'
  if (state === 'starting') return 'Starting collection'
  if (state === 'waiting') return 'Scheduled collection · waiting for next poll'
  return 'Source status unknown'
}

export function IngestionInfo({ data, meta }: { data: Dataset; meta: Meta }) {
  const s = data.ingestion
  return (
    <div className="ingestion-info">
      <dl>
        <dt>M3 Collection Status</dt>
        <dd>{sourceStateLabel(s?.state, s?.overdue, s?.pause_reason)}</dd>
        <dt>Telemetry pipeline</dt>
        <dd>{s?.pipeline || 'Unknown'}</dd>
        <dt>Last successful source API call</dt>
        <dd>{utc(s?.last_success_at)}</dd>
        <dt>Next poll</dt>
        <dd>{utc(s?.next_poll_at)}</dd>
        <dt>Source interval</dt>
        <dd>{s?.interval_seconds ? `${s.interval_seconds} seconds` : 'Unknown'}</dd>
        <dt>
          {s?.budget_scope === 'project_month_utc'
            ? `Project requests · month ${s.budget_period || 'UTC'}`
            : 'Session requests'}
        </dt>
        <dd>
          {fmt(s?.requests_used)} / {fmt(s?.session_request_budget)}
        </dd>
        <dt>Latest aggregate write</dt>
        <dd>{utc(meta.latest_ingested_at)}</dd>
        <dt>Frontend refresh</dt>
        <dd>{utc(meta.fetched_at)}</dd>
      </dl>
      <p className="notice">
        Counters apply to the session or project UTC month, depending on mode; they are not the
        remaining account quota. A successful poll does not mean every flight just changed status.
      </p>
      {s?.has_error && (
        <p className="warning">
          Collection session encountered an error. Check M3 logs; sensitive details are not
          displayed.
        </p>
      )}
    </div>
  )
}
export function StreamingPage({
  data: fullData,
  meta,
  params,
  update,
}: {
  data: Dataset
  meta: Meta
  params: URLSearchParams
  update: Update
}) {
  const [selectedCarriers, setSelectedCarriers] = useState<string[]>([])
  const [selectedAirports, setSelectedAirports] = useState<string[]>([])
  const currentTab = params.get('tab') || 'pulse'
  const dimension =
    currentTab === 'rank' ? 'carrier' : params.get('stream_airport') === 'dest' ? 'dest' : 'origin'
  const selected =
    currentTab === 'rank' ? selectedCarriers : currentTab === 'airports' ? selectedAirports : []
  const data = selectDimensions(fullData, dimension, selected)
  const t = data.totals as Row,
    tab = params.get('tab') || 'pulse',
    s = data.ingestion
  const matching = s?.source === meta.source && (!s.pipeline || s.pipeline === meta.pipeline)
  const active =
    matching && !s?.overdue && ['starting', 'polling', 'waiting'].includes(s?.state || '')
  const status = matching
    ? sourceStateLabel(s?.state, s?.overdue, s?.pause_reason)
    : 'Source status unknown'

  return (
    <>
      <div className="signal-strip">
        <span className={'status-dot ' + (active ? 'active' : '')} />
        <strong>{meta.source === 'aviationstack' ? 'AviationStack' : 'Simulated'}</strong>
        <span role="status" aria-atomic="true">
          {status}
        </span>
        <span className="signal-right">Aggregate: {utc(meta.latest_ingested_at)}</span>
      </div>
      <div className="window-heading">
        <div>
          <p className="eyebrow">SELECTED OBSERVATION WINDOW</p>
          <h2>
            {meta.window_start
              ? utc(meta.window_start) + ' → ' + utc(meta.window_end)
              : 'No matching window'}
          </h2>
        </div>
        <span className="badge">{SCOPES[meta.scope || 'all']}</span>
      </div>
      <KPIs totals={t} stream />
      <p className="method-note">
        Valid departure delay sample: <b>{fmt(t.dep_n)}</b> · Delay ≥60 min:{' '}
        <b>{fmt(t.delayed60)}</b> · Mean positive delay:{' '}
        <b>{fmt(t.avg_dep_delay_pos, 'avg_dep_delay_pos')} min</b>. Counts are per window; multiple
        windows are not added into unique physical flights.
      </p>
      <Tabs
        value={tab}
        options={[
          ['pulse', 'Overview'],
          ['time', 'Time & Seasonality'],
          ['rank', 'Airlines'],
          ['airports', 'Departure Airports'],
          ['network', 'Routes'],
          ['delay', 'Delay Distribution'],
          ['advanced', 'Advanced Analytics'],
          ['quality', 'Data Quality'],
        ]}
        onChange={(v) => update({ tab: v })}
      />
      {['rank', 'airports'].includes(tab) && (
        <DimensionPicker
          label={tab === 'rank' ? 'Compare airlines' : 'Compare departure airports'}
          options={(fullData.rankings?.[dimension] || []).map((r) => String(r[dimension] || ''))}
          selected={selected}
          onChange={tab === 'rank' ? setSelectedCarriers : setSelectedAirports}
        />
      )}
      <StreamingVisuals data={data} meta={meta} tab={tab} params={params} update={update} />
      {tab === 'quality' && (
        <div className="panel quality-panel">
          <h2>Source &amp; Observation Quality</h2>
          <IngestionInfo data={data} meta={meta} />
          <p className="muted">
            Read {fmt(meta.read)} documents · Invalid: {fmt(meta.invalid)} · Compatible legacy
            schema: {fmt(data.details?.legacy_count)}.
          </p>
          <p>API → Kafka → Spark Structured Streaming → MongoDB → Dashboard.</p>
          <p className="muted">
            Window time and write time are separate. API response time differs from the time an
            aircraft's status changes.
          </p>
        </div>
      )}
    </>
  )
}
export function StatusPage({ data, meta }: { data: Dataset; meta: Meta }) {
  const rows = data.series as Row[],
    coverage = data.coverage as Row
  return (
    <>
      <KPIs totals={data.totals as Row} status />
      <div className="chart-grid wide-left">
        <Chart
          title="Tables Serving the Dashboard"
          kicker="SERVING INVENTORY"
          option={bars(rows, 'collection', 'documents', true)}
          rows={rows}
          height={600}
          note="Document counts from the published snapshot manifest; excludes metadata collections."
        />
        <section className="panel quality-panel">
          <p className="eyebrow">VERIFIED SNAPSHOT</p>
          <h2>Scope &amp; Processing Time</h2>
          <dl>
            <dt>Snapshot</dt>
            <dd className="mono">{meta.snapshot_id}</dd>
            <dt>Coverage</dt>
            <dd>
              {Array.isArray(coverage.months)
                ? coverage.months[0] + ' → ' + coverage.months.at(-1)
                : 'Not available'}
            </dd>
            <dt>Export M2</dt>
            <dd>{utc(data.details?.exported_at)}</dd>
            <dt>Check MongoDB</dt>
            <dd>{utc(data.details?.verified_at)}</dd>
          </dl>
          <p className="notice">
            Export/ingest time is not BTS collection time. Historical and Streaming have separate
            provenance.
          </p>
          <IngestionInfo data={data} meta={meta} />
        </section>
      </div>
    </>
  )
}
