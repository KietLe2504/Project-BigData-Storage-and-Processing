import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Info,
  Funnel,
  CheckCircle,
  AirplaneTilt,
  Timer,
  ChartBar,
  X,
  ArrowSquareOut,
} from '@phosphor-icons/react'
import { Link } from 'react-router-dom'
import { Chart, axis, bars, donut, line, type Option } from './Chart'
import * as adv from './AdvancedCharts'
import * as cc from './commandCharts'
import { ObservationCalendar, Unavailable } from './StreamingAdvanced'
import { Button } from './ui/button'
import { Sheet } from './ui/dialog'
import { Select, IngestionInfo } from '../pages'
import { DimensionPicker, selectDimensions } from './DimensionPicker'
import { HistoricalExtras, DelaySegments, CoverageBullet, lollipop } from './ChecklistCharts'
import {
  request,
  num,
  fmt,
  utc,
  LABELS,
  type Dataset,
  type Envelope,
  type Meta,
  type Row,
} from '../data'
import type { Update } from './DataTable'
const RouteMap = lazy(() => import('./RouteMap'))

type Props = { data: Dataset; meta: Meta; params: URLSearchParams; update: Update }
const arr = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])
const sorted = (rows: Row[]) => [...rows].sort((a, b) => Number(b.flights) - Number(a.flights))

function Card({
  title,
  children,
  code,
  className = '',
}: {
  title: string
  children: ReactNode
  code?: string
  className?: string
}) {
  return (
    <section className={'panel command-card ' + className}>
      <div className="command-card-head">
        <h2>{title}</h2>
        {code && <span className="chart-id">{code}</span>}
      </div>
      {children}
    </section>
  )
}
export function Plot({ rows, ...props }: Parameters<typeof Chart>[0]) {
  return rows?.length ? (
    <Chart {...props} rows={rows} />
  ) : (
    <Unavailable title={props.title} text="No matching data available." />
  )
}
function Spark({ rows, field }: { rows: Row[]; field: string }) {
  const values = rows.map((r, i) => ({ x: i, n: num(r[field]) })),
    valid = values.filter((v) => v.n !== null)
  if (valid.length < 2) return <span className="spark-unavailable">Not enough time points</span>
  const low = Math.min(...valid.map((v) => v.n!)),
    high = Math.max(...valid.map((v) => v.n!)),
    scale = high - low || 1
  const path = values
    .map((v, i) =>
      v.n === null
        ? ''
        : `${i === 0 || values[i - 1].n === null ? 'M' : 'L'}${(v.x / Math.max(1, values.length - 1)) * 180},${25 - ((v.n - low) / scale) * 22}`,
    )
    .join(' ')
  return (
    <svg className="kpi-spark" viewBox="0 0 180 28" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
export function CommandKPIs({
  totals,
  rows = [],
  stream = false,
}: {
  totals: Row
  rows?: Row[]
  stream?: boolean
}) {
  const fields = stream
    ? [
        'flights',
        'otp_departure',
        'delay_coverage_rate',
        'avg_dep_delay_pos',
        'cancelled',
        'diverted',
      ]
    : [
        'flights',
        'otp_scheduled',
        'delay15_rate',
        'severe60_rate',
        'cancel_rate',
        'reliability_score',
        'divert_rate',
      ]
  const labels = stream
    ? [
        'Observed flights',
        'Departure OTP',
        'Delay coverage',
        'Mean positive delay',
        'Cancelled',
        'Diverted',
      ]
    : [
        'Total flights',
        'Scheduled OTP',
        'Arrival delay ≥15 min',
        'Arrival delay ≥60 min',
        'Cancellation rate',
        'Reliability score',
        'Diversion rate',
      ]
  const colors = stream
    ? [
        cc.SEMANTIC.volume,
        cc.SEMANTIC.ontime,
        cc.SEMANTIC.volume,
        cc.SEMANTIC.delay,
        cc.SEMANTIC.cancelled,
        cc.SEMANTIC.diverted,
      ]
    : [
        cc.SEMANTIC.volume,
        cc.SEMANTIC.ontime,
        cc.SEMANTIC.delay,
        cc.SEMANTIC.severe,
        cc.SEMANTIC.cancelled,
        cc.SEMANTIC.diverted,
        cc.SEMANTIC.diverted,
      ]
  return (
    <div className="kpi-grid command-kpis">
      {fields.map((key, i) => (
        <article
          key={key}
          className="kpi-card"
          style={{ '--card-accent': colors[i] } as React.CSSProperties}
        >
          <div className="kpi-top">
            {i === 0 ? (
              <AirplaneTilt aria-hidden size={15} />
            ) : i === 1 ? (
              <CheckCircle aria-hidden size={15} />
            ) : i === 3 ? (
              <Timer aria-hidden size={15} />
            ) : (
              <ChartBar aria-hidden size={15} />
            )}
            <span>{labels[i]}</span>
          </div>
          <strong data-testid={'kpi-' + key}>
            {fmt(totals[key], key)}
            {key === 'avg_dep_delay_pos' && num(totals[key]) !== null && <small> min</small>}
          </strong>
          <span className="kpi-foot">
            {stream
              ? 'In the selected window'
              : key === 'otp_scheduled'
                ? 'on_time / flights'
                : key === 'reliability_score'
                  ? 'Project score · not a safety rating'
                  : 'Using KPI filters'}
          </span>
          <Spark rows={rows.filter((r) => r.period)} field={key} />
        </article>
      ))}
    </div>
  )
}
function Severity({ t, stream = false }: { t: Row; stream?: boolean }) {
  const n = num(t[stream ? 'dep_n' : 'arr_n']),
    a = num(t.on_time),
    l = num(t.delayed15),
    s = num(t.delayed60)
  const valid =
    n !== null && n > 0 && a !== null && l !== null && s !== null && a + l === n && s <= l
  const rows = valid
    ? [
        { group: '<15 min', n: a },
        { group: '15–59 min', n: l - s },
        { group: '≥60 min', n: s },
      ]
    : []
  const option = donut(
    rows.map((r) => r.group),
    rows.map((r) => r.n),
  )
  option.color = [cc.SEMANTIC.ontime, cc.SEMANTIC.delay, cc.SEMANTIC.severe]
  return (
    <Plot
      title="Delay Breakdown"
      kicker={stream ? 'S02 · DEPARTURE' : 'H33 · ARRIVAL'}
      option={option}
      rows={rows}
      height={185}
      note={`Valid sample: ${fmt(n)}. The three groups do not overlap; cancellations/diversions are counted separately.`}
    />
  )
}
function Rank({
  rows,
  dim,
  onSelect,
  title = 'Traffic Ranking',
}: {
  rows: Row[]
  dim: string
  onSelect?: (r: Row) => void
  title?: string
}) {
  const top = sorted(
      rows.filter((r) => typeof r[dim] === 'string' && String(r[dim]).trim().length > 0),
    ).slice(0, 6),
    max = Math.max(1, ...top.map((r) => Number(r.flights)))
  return (
    <Card title={title}>
      <div className="rank-list">
        {top.length ? (
          top.map((r, i) => (
            <button
              className="rank-row"
              key={String(r[dim])}
              disabled={!onSelect}
              onClick={() => onSelect?.(r)}
            >
              <span className="rank-number">{String(i + 1).padStart(2, '0')}</span>
              <b>{String(r[dim])}</b>
              <span className="rank-bar">
                <i style={{ width: (100 * Number(r.flights)) / max + '%' }} />
              </span>
              <span>{fmt(r.flights)}</span>
            </button>
          ))
        ) : (
          <p className="empty">No observations available</p>
        )}
      </div>
    </Card>
  )
}
function Causes({ rows }: { rows: Row[] }) {
  const keys = ['carrier', 'weather', 'nas', 'late_aircraft', 'security'],
    labels = ['Airline', 'Weather', 'NAS', 'Late-arriving aircraft', 'Security']
  const values = keys.map((key, i) => ({
    name: labels[i],
    minutes:
      rows.length && rows.every((r) => num(r['cause_' + key]) !== null)
        ? rows.reduce((s, r) => s + Number(r['cause_' + key]), 0)
        : null,
  }))
  const causeOption = bars(values, 'name', 'minutes', true)
  causeOption.xAxis = {
    ...axis('Minutes'),
    nameLocation: 'middle',
    nameGap: 32,
    splitNumber: 3,
    axisLabel: {
      hideOverlap: true,
      formatter: (v: number) =>
        new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v),
    },
  }
  causeOption.legend = { show: false }
  return (
    <Plot
      title="Delay Causes"
      kicker="H34 · MINUTES"
      option={causeOption}
      rows={values.some((r) => num(r.minutes) !== null) ? values : []}
      height={195}
      note="Total delay-cause minutes reported by BTS, not a flight count."
    />
  )
}
function Coverage({ t }: { t: Row }) {
  const rate = num(t.delay_coverage_rate)
  return (
    <Card title="Delay sample coverage" code="S07">
      <div className="coverage-value">
        {fmt(rate, 'rate')}
        <span>
          {fmt(t.dep_n)} / {fmt(t.flights)} samples
        </span>
      </div>
      {rate !== null && <progress max={1} value={rate} aria-label="Departure delay coverage" />}
      <p className="compact-note">
        OTP: {fmt(t.otp_departure, 'otp_departure')} of valid samples. Missing delay:{' '}
        {num(t.flights) !== null && num(t.dep_n) !== null && Number(t.flights) >= Number(t.dep_n)
          ? fmt(Number(t.flights) - Number(t.dep_n))
          : '—'}
        .
      </p>
    </Card>
  )
}
function Selection({
  params,
  update,
  stream = false,
}: {
  params: URLSearchParams
  update: Update
  stream?: boolean
}) {
  const dims = ['carrier', 'origin', 'dest'].filter((k) => params.get(k))
  if (!dims.length) return null
  return (
    <div className="selection-chips">
      <Funnel size={14} />
      {dims.map((k) => (
        <Button size="sm" key={k} onClick={() => update({ [k]: undefined })}>
          {LABELS[k]}: {params.get(k)}
          <X size={12} />
        </Button>
      ))}
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          update({
            carrier: undefined,
            origin: undefined,
            dest: undefined,
            ...(stream ? { scope: 'all' } : {}),
          })
        }
      >
        Clear selection
      </Button>
    </div>
  )
}
function Distribution({
  profile,
  dim = 'group',
  stream = false,
  title = 'Delay Distribution',
}: {
  profile: Row
  dim?: string
  stream?: boolean
  title?: string
}) {
  const stats = arr(profile.statistics).filter((r) => Number(r.n) >= 20),
    rows = stream ? stats : arr(profile.boxes)
  return (
    <Plot
      title={title}
      kicker={stream ? 'R-7 · N ≥20' : 'NEAREST RANK · N ≥30'}
      option={cc.box(rows.slice(0, 10), dim, stream)}
      rows={profile.complete === false ? [] : rows}
      height={250}
      note={
        stream
          ? 'Departure delay. Min/max whiskers; R-7 quartiles for each group/window.'
          : 'BTS: Tukey whiskers and nearest-rank quartiles. Quartiles are not pooled across groups.'
      }
    />
  )
}
function MapHero({
  data,
  caption,
  onSelect,
  metric = 'delay15_rate',
  airportDimension,
}: {
  data: Dataset
  caption: string
  onSelect?: (r: Row) => void
  metric?: string
  airportDimension?: string
}) {
  return (
    <div className="command-map-hero">
      <Suspense fallback={<div className="skeleton chart-skeleton" />}>
        <RouteMap
          compact
          caption={caption}
          edges={arr(data.map_edges)}
          nodes={arr(data.map_nodes)}
          metric={metric}
          onSelect={onSelect}
          airportPoints={
            airportDimension ? arr(data.profile?.[airportDimension + '_nodes']) : undefined
          }
          stateMetrics={data.rankings?.origin || arr(data.series).filter((r) => r.state)}
        />
      </Suspense>
    </div>
  )
}
function Reference({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>
}

export function HistoricalCommand({
  data: fullData,
  meta,
  params,
  update,
  metadata,
  page,
}: { page: string; metadata?: Envelope } & Props) {
  const [drawer, setDrawer] = useState<Row | null>(null)
  const [chosenCarriers, setChosenCarriers] = useState<string[]>([])
  const [chosenAirports, setChosenAirports] = useState<string[]>([])
  const dimension = page === 'airlines' ? 'carrier' : 'origin'
  const chosen = page === 'airlines' ? chosenCarriers : page === 'airports' ? chosenAirports : []
  const data = selectDimensions(fullData, dimension, chosen)
  const coverage = (metadata?.data.coverage || {}) as Row,
    periods = Array.isArray(coverage.months) ? (coverage.months as string[]) : []
  const completeYears = [...new Set(periods.map((p) => p.slice(0, 4)))].filter(
    (y) => periods.filter((p) => p.startsWith(y)).length === 12,
  )
  const single = params.get('years')?.split(',').filter(Boolean),
    reference =
      params.get('reference_year') ||
      (single?.length === 1 ? single[0] : completeYears.at(-1) || periods.at(-1)?.slice(0, 4))
  const variable = params.get('var') === 'dep' ? 'dep' : 'arr',
    population = params.get('population') === 'late' ? 'late' : 'all'
  const q = new URLSearchParams({ var: variable, population })
  if (reference) q.set('year', reference)
  const query = useQuery({
    queryKey: ['command-profile', meta.snapshot_id, q.toString()],
    queryFn: ({ signal }) => request('visualizations?' + q, signal),
    enabled: !!meta.snapshot_id,
    staleTime: 60000,
  })
  const compatible = query.data?.meta.snapshot_id === meta.snapshot_id,
    unselected = compatible ? query.data?.data : undefined,
    v = unselected ? selectDimensions(unselected, dimension, chosen) : undefined
  const p = (v?.profile || {}) as Row,
    ref = Number(v?.details?.year) || Number(reference),
    carriers = arr(v?.share),
    airports = arr(v?.series),
    routes = arr(v?.comparison),
    boxes = arr(p.boxes),
    monthly = arr(p.monthly).map((r) => ({
      ...r,
      period: `${r.year}-${String(r.month).padStart(2, '0')}-01`,
      flights_per_day: Number(r.n_days) > 0 ? Number(r.flights) / Number(r.n_days) : null,
    }))
  const t = data.totals as Row
  const referenceNote = `BTS reference ${ref || '—'} · ${arr(v?.map_edges).length} routes with coordinates · independent of secondary KPI filters`
  const hist = arr(p.histogram).filter(
    (r) =>
      r.var === variable &&
      (!params.get('carrier') || params.get('carrier')!.split(',').includes(String(r.carrier))),
  )
  const windowHist = hist.filter((r) => Number(r.bucket) >= -60 && Number(r.bucket) < 240),
    h = adv.histogram(windowHist)
  const topBoxes = sorted(boxes.map((r) => ({ ...r, flights: r.n }))).slice(0, 10)
  const note = `BTS ${ref} · ${variable === 'arr' ? 'arrival' : 'departure'} · ${population}.`
  useEffect(() => {
    const reset = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(null)
      }
    }
    window.addEventListener('keydown', reset)
    return () => window.removeEventListener('keydown', reset)
  }, [])
  const select = (row: Row) => setDrawer(row)
  const rail = (
    <>
      <Causes rows={carriers} />
      <Severity t={t} />
    </>
  )
  const profileError = query.error ? (
    <p className="warning" role="alert">
      Unable to load the reference layer.{' '}
      <Button size="sm" onClick={() => query.refetch()}>
        Retry
      </Button>
    </p>
  ) : null
  return (
    <>
      <Selection params={params} update={update} />
      {['airlines', 'airports'].includes(page) && (
        <DimensionPicker
          label={page === 'airlines' ? 'Compare airlines' : 'Compare departure airports'}
          options={[
            ...arr(page === 'airlines' ? unselected?.share : unselected?.series),
            ...arr(fullData.comparison),
          ]
            .map((r) => String(r[dimension] || ''))
            .filter(Boolean)}
          selected={chosen}
          onChange={page === 'airlines' ? setChosenCarriers : setChosenAirports}
        />
      )}
      {page !== 'status' && page !== 'distributions' && (
        <CommandKPIs totals={t} rows={arr(data.series)} />
      )}
      <div className="command-context">
        <Sheet
          title="Scope & Methodology"
          trigger={
            <Button size="icon" variant="ghost" aria-label="Scope and methodology">
              <Info />
            </Button>
          }
        >
          <h3>Historical · BTS</h3>
          <p>
            KPI cards and the table follow the current filters. The map and reference charts use a
            separate, labeled year. Incompatible aggregation grains are not combined.
          </p>
          <dl>
            <dt>Snapshot</dt>
            <dd>{meta.snapshot_id}</dd>
            <dt>Reference</dt>
            <dd>{ref}</dd>
            <dt>Arrival sample</dt>
            <dd>{fmt(t.arr_n)}</dd>
            <dt>Days with data</dt>
            <dd>{fmt(t.n_days)}</dd>
          </dl>
          <p>
            Daily, monthly and yearly tables are not added together. Rates are recalculated from
            total counts; compare Q1 across years for 2026. The map connects airport endpoints.
          </p>
          <p>
            Scheduled OTP = on-time flights / all scheduled flights. The reliability score is a
            project metric, not an aviation safety rating. Each sparkline uses its card's KPI scope;
            missing data stays blank.
          </p>
        </Sheet>
      </div>
      {profileError}
      <div className="command-reference-controls">
        <Select
          label="Map year"
          value={String(ref || reference || '')}
          options={metadata?.data.options?.years || []}
          onChange={(value) => update({ reference_year: value })}
        />
      </div>
      {!v && query.isPending ? (
        <div className="skeleton command-loading" />
      ) : (
        <>
          {page === 'overview' && (
            <>
              <div className="command-stage">
                <MapHero data={v || data} caption={referenceNote} onSelect={select} />
                <aside className="insight-rail" aria-label="Overview insights">
                  {rail}
                </aside>
              </div>
              <div className="command-bottom">
                <Plot
                  title="Monthly Traffic"
                  kicker="H02 · FLIGHTS"
                  rows={arr(data.series)}
                  option={line(arr(data.series), 'period', [['flights', 'Flights']])}
                  height={255}
                  note="Uses the KPI scope; periods without data stay blank."
                  zoom
                />
                <Plot
                  title="Disruption Calendar"
                  controls={
                    <Select
                      label="Calendar metric"
                      value={params.get('calendar_metric') || 'cancel_rate'}
                      options={[
                        ['flights', 'Flights'],
                        ['delay15_rate', 'Delay ≥15 min'],
                        ['cancel_rate', 'Cancellation rate'],
                      ]}
                      onChange={(v) => update({ calendar_metric: v })}
                    />
                  }
                  kicker={`H05 · BTS ${ref}`}
                  rows={arr(p.calendar)}
                  option={adv.calendar(
                    arr(p.calendar),
                    ref,
                    params.get('calendar_metric') || 'cancel_rate',
                  )}
                  height={255}
                  note={`Actual calendar for ${ref}; color uses the selected metric. Missing days remain blank; no average calendar across years.`}
                />
                <Plot
                  title="Delay Histogram"
                  kicker={`H31 · ${ref} · 5-MINUTE BINS`}
                  rows={h.rows}
                  option={h.option}
                  height={255}
                  note={
                    note +
                    ' Range [−60,240); out-of-range tails are available in the Explore table.'
                  }
                />
              </div>
              <details className="command-explore">
                <summary>Seasonality &amp; Year-over-Year · H03–H07</summary>
                <TimeInsights
                  monthly={monthly}
                  daily={arr(p.calendar)}
                  hours={arr(p.hourly)}
                  year={ref}
                />
              </details>
            </>
          )}
          {page === 'airlines' && (
            <>
              <div className="command-stage">
                <Plot
                  title="Airline Share"
                  kicker="H09 · KPI FILTER SCOPE"
                  rows={arr(data.share)}
                  option={cc.tree(arr(data.share), 'carrier')}
                  height={430}
                  onSelect={select}
                  note="Area = flights; smaller groups are combined as Other."
                />
                <aside className="insight-rail">
                  <Rank
                    rows={arr(data.comparison)}
                    dim="carrier"
                    title="Busiest Airlines"
                    onSelect={select}
                  />
                  <Plot
                    title="Delay Tail Risk"
                    kicker={`H14 · REFERENCE ${ref}`}
                    rows={topBoxes}
                    option={cc.tail(topBoxes)}
                    height={195}
                    note="P90/P95/P99 for each airline; quantiles are not pooled."
                  />
                </aside>
              </div>
              <Reference>
                Reference year {ref}; the panels below are independent of secondary KPI filters.
              </Reference>
              <div className="command-bottom">
                <Plot
                  title="Monthly Airline Share"
                  kicker="H15 · FLIGHTS"
                  rows={arr(v?.yearly)}
                  option={adv.river(arr(v?.yearly))}
                  height={280}
                  note={`Top 5 + Other, BTS ${ref}; months without coverage are not treated as zero.`}
                />
                <Distribution
                  profile={{ boxes: topBoxes }}
                  dim="carrier"
                  title="Delay by Airline"
                />
                <Plot
                  title="Performance Profile"
                  kicker="H11 · HIGHER IS BETTER"
                  rows={carriers}
                  option={cc.parallel(sorted(carriers), 'carrier')}
                  height={280}
                  note="Scheduled OTP, 1−cancel, 1−severe and 1−divert on a 0–100% scale."
                />
              </div>
              <details className="command-explore">
                <summary>Ranking, Scale &amp; Year-over-Year · H10/H12/H16</summary>
                <AirlineChanges rows={arr(p.carrier_monthly_all)} year={ref} />
                <div className="chart-grid">
                  <Plot
                    title="OTP Ranking"
                    kicker={`H10 · ${ref}`}
                    rows={arr(v?.yearly)}
                    option={cc.bump(arr(v?.yearly))}
                    note="Top 8 by traffic; monthly scheduled OTP ranking, minimum 1,000 flights. Missing samples stay blank."
                  />
                  <Plot
                    title="Scale & Performance"
                    kicker="H12 · MINUTES / FLIGHTS"
                    rows={carriers}
                    option={cc.bubble(carriers, 'carrier')}
                    note="Size = arr_n; color shows cancellation rate. Values are not jittered."
                  />
                </div>
                <TimeInsights monthly={monthly} daily={[]} hours={[]} year={ref} />
              </details>
            </>
          )}
          {page === 'airports' && (
            <>
              <div className="command-stage">
                <MapHero
                  data={v || data}
                  caption={referenceNote}
                  onSelect={select}
                  airportDimension={page === 'airports' ? 'origin' : undefined}
                />
                <aside className="insight-rail">
                  <Rank
                    rows={arr(data.comparison)}
                    dim="origin"
                    title="Departure Airports"
                    onSelect={select}
                  />
                  <Severity t={t} />
                </aside>
              </div>
              <Reference>
                Reference {ref}: delay for an origin group describes flights departing from that
                airport.
              </Reference>
              <div className="command-bottom">
                <Plot
                  title="Scale & Performance"
                  kicker="H18 · REFERENCE"
                  rows={airports}
                  option={cc.bubble(airports, 'origin')}
                  height={270}
                  note="Flights × mean positive departure delay; size = distinct destinations, color = cancellation rate."
                />
                <Plot
                  title="Airport Seasonality"
                  controls={
                    <Select
                      label="Airport monthly metric"
                      value={params.get('airport_month_metric') || 'otp_scheduled'}
                      options={[
                        ['flights', 'Flights'],
                        ['otp_scheduled', 'Scheduled OTP'],
                        ['delay15_rate', 'Delay ≥15 min'],
                        ['cancel_rate', 'Cancellation rate'],
                      ]}
                      onChange={(v) => update({ airport_month_metric: v })}
                    />
                  }
                  kicker="H19 · OTP SCHEDULED"
                  rows={arr(p.airport_monthly).filter((r) =>
                    sorted(airports)
                      .slice(0, 8)
                      .some((a) => a.origin === r.origin),
                  )}
                  option={cc.heat(
                    arr(p.airport_monthly).filter((r) =>
                      sorted(airports)
                        .slice(0, 8)
                        .some((a) => a.origin === r.origin),
                    ),
                    'month',
                    'origin',
                    params.get('airport_month_metric') || 'otp_scheduled',
                  )}
                  height={270}
                  note={`${ref}, Top 8 airports by flights; missing months stay blank.`}
                />
                <Plot
                  title="State · Airport · Airline"
                  kicker={`H20 · ${ref}`}
                  rows={arr(p.hierarchy)}
                  option={adv.sunburst(adv.hierarchy(arr(p.hierarchy)))}
                  height={270}
                  note="Area = flights at year/carrier/origin grain; Unknown is a separate group."
                />
              </div>
              <details className="command-explore">
                <summary>Departures / Arrivals &amp; Destinations · H21/H24</summary>
                <div className="chart-grid">
                  <Plot
                    title="Departure–Arrival Balance"
                    kicker={`H21 · ${ref}`}
                    rows={airportBalance(airports, arr(p.arrivals))}
                    option={butterfly(airportBalance(airports, arr(p.arrivals)))}
                    note="Departures by origin, arrivals by destination; route counts from the same year."
                  />
                  <Plot
                    title="Destination Airport Performance"
                    kicker={`H24 · ${ref}`}
                    rows={arr(p.arrivals)}
                    option={cc.bubble(arr(p.arrivals), 'dest')}
                    note="Grouped by destination on BTS routes; origin KPIs are not used to infer destination delays."
                  />
                </div>
              </details>
            </>
          )}
          {page === 'routes' && (
            <>
              <div className="command-stage">
                <MapHero
                  data={data}
                  caption={`Route filter scope · year ${params.get('years') || 'API default'} · Top ${params.get('top') || 150}`}
                  onSelect={select}
                />
                <aside className="insight-rail">
                  <Rank
                    rows={arr(data.series)
                      .filter(
                        (r) =>
                          typeof r.origin === 'string' &&
                          r.origin.trim() &&
                          typeof r.dest === 'string' &&
                          r.dest.trim(),
                      )
                      .map((r) => ({ ...r, route: `${r.origin} → ${r.dest}` }))}
                    dim="route"
                    title="Busiest Routes"
                    onSelect={select}
                  />
                  <Severity t={t} />
                </aside>
              </div>
              <div className="command-bottom">
                <Plot
                  title="Origin–Destination Matrix"
                  controls={
                    <Select
                      label="Route matrix metric"
                      value={params.get('route_matrix_metric') || 'flights'}
                      options={[
                        ['flights', 'Flights'],
                        ['otp_scheduled', 'Scheduled OTP'],
                        ['delay15_rate', 'Delay ≥15 min'],
                        ['cancel_rate', 'Cancellation rate'],
                      ]}
                      onChange={(v) => update({ route_matrix_metric: v })}
                    />
                  }
                  kicker="H27 · ROUTE FILTER SCOPE"
                  rows={arr(data.series).slice(0, 80)}
                  option={cc.heat(
                    arr(data.series).slice(0, 80),
                    'dest',
                    'origin',
                    params.get('route_matrix_metric') || 'flights',
                  )}
                  height={290}
                  note="Directed routes; Top 80 by traffic. Cells without records stay blank."
                />
                <Plot
                  title="Airport · Airline · Destination"
                  kicker={`H26 · REFERENCE ${ref}`}
                  rows={arr(p.route_carriers).slice(0, 120)}
                  option={tripleSankey(arr(p.route_carriers))}
                  height={290}
                  note="Published supplement matching the snapshot/data_version; Top 60 records. These are not connecting itineraries."
                />
                <Plot
                  title="Airport Network"
                  kicker={`H28 · EXPLORE ${ref}`}
                  rows={routes}
                  option={adv.network(routes)}
                  height={290}
                  note="Subnetwork of reference routes. Node size reflects traffic; no inferred PageRank."
                />
              </div>
            </>
          )}
          {page === 'distributions' && (
            <>
              <div className="command-delay-controls">
                <Select
                  label="Delay variable"
                  value={variable}
                  options={[
                    ['arr', 'Arrival delay'],
                    ['dep', 'Departure delay'],
                  ]}
                  onChange={(value) => update({ var: value })}
                />
                <Select
                  label="Box Plot population"
                  value={population}
                  options={[
                    ['all', 'All valid samples'],
                    ['late', 'Delayed ≥15 min samples'],
                  ]}
                  onChange={(value) => update({ population: value })}
                />
              </div>
              <div className="command-stage">
                <Plot
                  title="Delay Distribution"
                  kicker={`H31 · ${note}`}
                  rows={population === 'all' ? h.rows : []}
                  option={h.option}
                  height={430}
                  note="Minutes per 5-minute bin. The artifact covers all samples; late applies only to Box Plot. Bins are not filtered to fabricate a late distribution."
                />
                <aside className="insight-rail">
                  <Causes rows={carriers} />
                  <Plot
                    title="Delay Tail Risk"
                    kicker="H14 · MINUTES"
                    rows={topBoxes}
                    option={cc.tail(topBoxes)}
                    height={200}
                    note="P90/P95/P99 from Box Plot statistics for the selected airline/year."
                  />
                </aside>
              </div>
              <div className="command-bottom">
                <Distribution profile={{ boxes: topBoxes }} dim="carrier" />
                <Plot
                  title="Monthly Distribution"
                  kicker="H32 · MINUTES"
                  rows={arr(p.monthly_boxes)}
                  option={cc.box(arr(p.monthly_boxes), 'month')}
                  height={270}
                  note={note + ' Tukey whiskers; quartiles are not pooled.'}
                />
                <Plot
                  title="Delay Recovery"
                  kicker="H36 · MINUTES"
                  rows={carriers.filter((r) => num(r.avg_air_gain) !== null)}
                  option={bars(carriers, 'carrier', 'avg_air_gain', true)}
                  height={270}
                  note="avg_air_gain = departure delay − arrival delay for gain_n samples; not flight duration."
                />
              </div>
              <details className="command-explore">
                <summary>Approximate Violin &amp; Causes · H31/H34/H36</summary>
                <div className="chart-grid">
                  <Plot
                    title="Airline Delay Density"
                    kicker="APPROXIMATE KDE"
                    rows={population === 'all' ? windowHist : []}
                    option={adv.violin(windowHist)}
                    note="KDE from 5-minute bins, 10-minute bandwidth. Not exact raw-data density; range [−60,240)."
                  />
                  <Plot
                    title="Causes by Airline"
                    kicker="H34 · TOTAL MINUTES"
                    rows={carriers}
                    option={causeSankey(carriers)}
                    note="Cause → carrier, weighted by minutes. Minutes are not used to infer flight counts."
                  />
                  <Plot
                    title="Cancellations & Diversions"
                    kicker="H36 · RATES"
                    rows={carriers}
                    option={{
                      legend: { bottom: 0 },
                      xAxis: {
                        ...axis('Rate'),
                        axisLabel: { formatter: (v: number) => fmt(v, 'rate') },
                      },
                      yAxis: { type: 'category', data: carriers.map((r) => r.carrier) },
                      series: [
                        {
                          type: 'scatter',
                          name: 'Cancelled',
                          itemStyle: { color: cc.SEMANTIC.cancelled },
                          data: carriers.map((r) => r.cancel_rate),
                        },
                        {
                          type: 'scatter',
                          name: 'Diverted',
                          itemStyle: { color: cc.SEMANTIC.diverted },
                          data: carriers.map((r) => r.divert_rate),
                        },
                      ],
                    }}
                    note={`Year ${ref}, counts / flights for each airline; these are not subsets of delay groups.`}
                  />
                </div>
              </details>
            </>
          )}
          {page === 'status' && <HealthHistorical data={data} meta={meta} profile={p} year={ref} />}
        </>
      )}
      <HistoricalExtras
        page={page}
        profile={p}
        carriers={carriers}
        totals={t}
        monthly={arr(data.series)}
      />
      <Sheet
        title="Selection Details"
        open={!!drawer}
        onOpenChange={(open) => !open && setDrawer(null)}
      >
        {drawer && (
          <>
            <h3>
              {String(drawer.code || drawer.carrier || drawer.origin || 'Profile')}
              {drawer.dest ? ' → ' + drawer.dest : ''}
            </h3>
            <dl>
              {Object.entries(drawer)
                .filter(
                  ([k, v]) =>
                    typeof v !== 'object' &&
                    [
                      'code',
                      'name',
                      'carrier',
                      'origin',
                      'dest',
                      'flights',
                      'dep_n',
                      'arr_n',
                      'otp_scheduled',
                      'delay15_rate',
                      'cancel_rate',
                      'movements',
                      'state',
                    ].includes(k),
                )
                .map(([k, v]) => (
                  <div className="detail-row" key={k}>
                    <dt>{LABELS[k] || k}</dt>
                    <dd>{fmt(v, k)}</dd>
                  </div>
                ))}
            </dl>
            {drawer.origin && drawer.dest ? (
              <Plot
                title="Airlines on Route"
                kicker={`H30 · REFERENCE ${ref}`}
                rows={arr(p.route_carriers).filter(
                  (r) => r.origin === drawer.origin && r.dest === drawer.dest,
                )}
                option={cc.tree(
                  arr(p.route_carriers).filter(
                    (r) => r.origin === drawer.origin && r.dest === drawer.dest,
                  ),
                  'carrier',
                )}
                height={260}
                note="Uses only route_carrier_counts matching the snapshot/version and reference year; the supplement has no airline–route delay KPIs."
              />
            ) : null}
            {(drawer.code || drawer.origin) && !drawer.dest && (
              <Plot
                title="Connected Airports"
                kicker="H23 · REFERENCE ROUTE SUBSET"
                rows={routes
                  .filter(
                    (r) =>
                      r.origin === (drawer.code || drawer.origin) ||
                      r.dest === (drawer.code || drawer.origin),
                  )
                  .map((r) => ({
                    ...r,
                    peer: r.origin === (drawer.code || drawer.origin) ? r.dest : r.origin,
                  }))
                  .slice(0, 20)}
                option={lollipop(
                  routes
                    .filter(
                      (r) =>
                        r.origin === (drawer.code || drawer.origin) ||
                        r.dest === (drawer.code || drawer.origin),
                    )
                    .map((r) => ({
                      ...r,
                      peer: r.origin === (drawer.code || drawer.origin) ? r.dest : r.origin,
                    }))
                    .slice(0, 20),
                  'peer',
                  'flights',
                )}
                height={450}
                note="Directed route records in the reference subset, at most 20 connections. Open full profile for the complete airport directory scope."
              />
            )}
            <p className="compact-note">
              Profile of the selected panel; reference selections do not change KPI filters
              automatically.
            </p>
            {(drawer.carrier || drawer.code || drawer.origin) && (
              <Link
                className="button button-outline button-md"
                to={`/directory?years=${ref}&kind=${drawer.carrier ? 'carriers' : 'airports'}&code=${encodeURIComponent(String(drawer.carrier || drawer.code || drawer.origin))}`}
              >
                Open full profile <ArrowSquareOut />
              </Link>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}

function TimeInsights({
  monthly,
  daily,
  hours,
  year,
}: {
  monthly: Row[]
  daily: Row[]
  hours: Row[]
  year: number
}) {
  const observedMonths = new Set(
    monthly.filter((r) => Number(r.year) === year).map((r) => Number(r.month)),
  )
  const previous = monthly.filter(
      (r) => Number(r.year) === year - 1 && observedMonths.has(Number(r.month)),
    ),
    current = monthly.filter((r) => Number(r.year) === year)
  const comparison: Row[] =
    previous.length === current.length && current.length > 0
      ? [
          { year: year - 1, ...rateSummary(previous) },
          { year, ...rateSummary(current) },
        ]
      : []
  const dow: Row[] = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    dow: ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day],
    ...rateSummary(
      daily.filter(
        (r) =>
          ((new Date(Date.UTC(Number(r.year), Number(r.month) - 1, Number(r.day))).getUTCDay() +
            6) %
            7) +
            1 ===
          day,
      ),
    ),
  }))
  return (
    <div className="chart-grid">
      <Plot
        title="Seasonality by Year"
        kicker="H04 · FLIGHTS / DAY"
        rows={monthly}
        option={cc.heat(monthly, 'month', 'year', 'flights_per_day')}
        note="Each cell uses that month's n_days; missing months stay blank, 2026 includes Q1 only."
      />
      <Plot
        title="Year-over-Year Comparison"
        kicker="H03 · OTP SCHEDULED"
        rows={comparison.filter((r) => Number(r.flights) > 0)}
        option={line(comparison, 'year', [['otp_scheduled', 'Scheduled OTP']], true)}
        note={`Only months available in year ${year}; both years require complete coverage. Rate changes are percentage points.`}
      />
      {daily.length > 0 && (
        <Plot
          title="Day of Week"
          kicker={`H07 · ${year}`}
          rows={dow.filter((r) => Number(r.flights) > 0)}
          option={lollipop(dow, 'dow', 'delay15_rate')}
          note="Numerators/denominators are pooled by actual day. Weekday and hour marginals are not joined."
        />
      )}
      {hours.length > 0 && (
        <Plot
          title="24-Hour Traffic Rhythm"
          kicker="H06 · FULL SNAPSHOT"
          rows={hours}
          option={line(hours, 'dep_hour', [['flights', 'Flights']])}
          note="Local scheduled departure hour; the hourly table has no year dimension. Year filters do not apply."
        />
      )}
    </div>
  )
}
function rateSummary(rows: Row[]): Row {
  const sum = (key: string) => rows.reduce((s, r) => s + (num(r[key]) ?? 0), 0),
    flights = sum('flights'),
    n = sum('arr_n')
  return {
    flights,
    otp_scheduled: flights ? sum('on_time') / flights : null,
    delay15_rate: n ? sum('delayed15') / n : null,
    cancel_rate: flights ? sum('cancelled') / flights : null,
  }
}
function airportBalance(origins: Row[], dests: Row[]): Row[] {
  const codes = [
    ...new Set([...origins.map((r) => String(r.origin)), ...dests.map((r) => String(r.dest))]),
  ]
  return codes
    .map((code) => ({
      code,
      departures: origins.find((r) => r.origin === code)?.flights || 0,
      arrivals: dests.find((r) => r.dest === code)?.flights || 0,
    }))
    .sort((a, b) => Number(b.departures) - Number(a.departures))
    .slice(0, 12)
}
function butterfly(rows: Row[]): Option {
  return {
    xAxis: axis('Flights · departures ← → arrivals'),
    yAxis: { type: 'category', data: rows.map((r) => r.code) },
    series: [
      {
        type: 'bar',
        name: 'Departures',
        stack: 'flow',
        data: rows.map((r) => -Number(r.departures)),
      },
      { type: 'bar', name: 'Arrivals', stack: 'flow', data: rows.map((r) => r.arrivals) },
    ],
  }
}
function tripleSankey(rows: Row[]): Option {
  const links = sorted(rows)
    .slice(0, 60)
    .flatMap((r) => [
      {
        source: 'Departures ' + r.origin,
        target: 'Airline ' + r.carrier,
        value: Number(r.flights),
      },
      { source: 'Airline ' + r.carrier, target: 'Arrivals ' + r.dest, value: Number(r.flights) },
    ])
  const grouped = new Map<string, { source: string; target: string; value: number }>()
  links.forEach((r) => {
    const k = r.source + '|' + r.target
    grouped.set(k, { ...r, value: r.value + (grouped.get(k)?.value || 0) })
  })
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'sankey',
        data: [...new Set(links.flatMap((r) => [r.source, r.target]))].map((name) => ({ name })),
        links: [...grouped.values()],
        left: 10,
        right: 80,
        top: 20,
        bottom: 25,
        lineStyle: { color: 'gradient', opacity: 0.35 },
        label: { color: '#e6eef8', fontSize: 11 },
      },
    ],
  }
}
function causeSankey(rows: Row[]): Option {
  const links = rows.flatMap((r) =>
    ['carrier', 'weather', 'nas', 'security', 'late_aircraft']
      .filter((k) => Number(r['cause_' + k]) > 0)
      .map((k) => ({ source: k, target: 'Airline ' + r.carrier, value: Number(r['cause_' + k]) })),
  )
  return {
    legend: { show: false },
    series: [
      {
        type: 'sankey',
        data: [...new Set(links.flatMap((r) => [r.source, r.target]))].map((name) => ({ name })),
        links,
        left: 10,
        right: 80,
        lineStyle: { color: 'gradient', opacity: 0.3 },
        label: { color: '#e6eef8' },
      },
    ],
  }
}
function HealthHistorical({
  data,
  meta,
  profile: p,
  year,
}: {
  data: Dataset
  meta: Meta
  profile: Row
  year: number
}) {
  const raw = arr(p.raw)[0],
    quality = arr(p.quality)[0],
    hdfs = (p.hdfs || {}) as Row
  const storage = arr(p.storage).map((r) => ({
      ...r,
      csv_mib: Number(r.csv_bytes) / 2 ** 20,
      parquet_mib: Number(r.parquet_bytes) / 2 ** 20,
      savings_rate:
        Number(r.csv_bytes) > 0 ? 1 - Number(r.parquet_bytes) / Number(r.csv_bytes) : null,
    })),
    valid =
      raw &&
      quality &&
      Number(raw.raw) >= Number(raw.valid_required) &&
      Number(raw.valid_required) >= Number(quality.clean)
  return (
    <>
      <div className="command-stage">
        <Plot
          title="Cleaning Process"
          kicker={`H44 · ${year}`}
          rows={valid ? [raw, quality] : []}
          option={valid ? adv.waterfall(raw, quality) : {}}
          height={390}
          note="Raw → required fields valid → clean. The valid-to-clean difference is not automatically labeled duplicates."
        />
        <aside className="insight-rail">
          <Card title="Active Snapshot" code="H49">
            <dl>
              <dt>Snapshot</dt>
              <dd>{meta.snapshot_id?.slice(0, 16)}</dd>
              <dt>Data tables</dt>
              <dd>{fmt(data.totals?.collections)}</dd>
              <dt>Source months</dt>
              <dd>{fmt(data.totals?.months)}</dd>
              <dt>Clean flights</dt>
              <dd>{fmt(data.totals?.flights)}</dd>
            </dl>
            <span className="source-tag">PUBLISHED SNAPSHOT</span>
          </Card>
          <Card title="HDFS Storage" code="H48">
            <div className="coverage-value">
              {num(hdfs.capacity) && num(hdfs.used) !== null
                ? fmt(Number(hdfs.used) / Number(hdfs.capacity), 'rate')
                : '—'}
            </div>
            {num(hdfs.capacity) !== null &&
              Number(hdfs.capacity) > 0 &&
              num(hdfs.used) !== null && (
                <progress
                  max={Number(hdfs.capacity)}
                  value={Number(hdfs.used)}
                  aria-label="HDFS storage used"
                />
              )}
            <p className="compact-note">
              Filesystem snapshot · {fmt(Number(hdfs.used) / 2 ** 30, 'delay')} GiB used. Profiling
              time is available in Explore.
            </p>
          </Card>
        </aside>
      </div>
      <div className="command-bottom">
        <Plot
          title="Missing Data"
          kicker="H45 · % CLEAN"
          rows={arr(p.quality_all)}
          option={adv.missing(arr(p.quality_all))}
          height={290}
          note="Null count / clean by year for 10 profiled fields; null does not always indicate an error."
        />
        <Plot
          title="Historical Coverage"
          kicker={
            arr(p.coverage).length ? 'H46 · CLEAN FLIGHTS / MONTH' : 'H46 · COVERAGE MANIFEST'
          }
          rows={arr(p.coverage).length ? arr(p.coverage) : coverageRows(data.coverage as Row)}
          option={cc.heat(
            arr(p.coverage).length ? arr(p.coverage) : coverageRows(data.coverage as Row),
            'month',
            'year',
            arr(p.coverage).length ? 'count' : 'observed',
          )}
          height={290}
          note={
            arr(p.coverage).length
              ? 'Clean flight counts by year/month from snapshot-matched profiling; missing months stay blank.'
              : '1 = month in the published manifest; no matching count supplement is available. Missing cells are not zero flights.'
          }
        />
        <Plot
          title="CSV vs Parquet"
          kicker="H47 · MIB"
          rows={storage}
          option={storageCompare(storage)}
          height={290}
          note="Profiled physical storage by year. Savings = 1−Parquet/CSV when CSV >0."
        />
      </div>
    </>
  )
}
function coverageRows(coverage: Row): Row[] {
  return (Array.isArray(coverage?.months) ? coverage.months : []).map((p: string) => ({
    year: p.slice(0, 4),
    month: p.slice(5, 7),
    observed: 1,
  }))
}
function storageCompare(rows: Row[]): Option {
  const years = rows.map((r) => String(r.year))
  return {
    legend: { bottom: 0, data: ['CSV', 'Parquet'] },
    grid: { left: 45, right: 25, top: 30, bottom: 55 },
    xAxis: axis('MiB'),
    yAxis: { type: 'category', data: years },
    tooltip: { trigger: 'item' },
    series: [
      ...rows.map((r) => ({
        type: 'line',
        silent: true,
        symbol: 'none',
        lineStyle: { color: '#587790', width: 2 },
        data: [
          [r.csv_mib, String(r.year)],
          [r.parquet_mib, String(r.year)],
        ],
      })),
      {
        name: 'CSV',
        type: 'scatter',
        symbolSize: 10,
        itemStyle: { color: '#38bdf8' },
        data: rows.map((r) => [r.csv_mib, String(r.year)]),
      },
      {
        name: 'Parquet',
        type: 'scatter',
        symbolSize: 10,
        itemStyle: { color: '#34d399' },
        data: rows.map((r) => [r.parquet_mib, String(r.year)]),
      },
    ],
  }
}

export function StreamingCommand({ data: fullData, meta, params, update }: Props) {
  const [chosenCarriers, setChosenCarriers] = useState<string[]>([])
  const [chosenOrigins, setChosenOrigins] = useState<string[]>([])
  const [chosenDestinations, setChosenDestinations] = useState<string[]>([])
  const selectedTab = params.get('tab') || 'pulse'
  const selectedDim =
    selectedTab === 'rank' ? 'carrier' : params.get('stream_airport') === 'dest' ? 'dest' : 'origin'
  const selected =
    selectedTab === 'rank'
      ? chosenCarriers
      : selectedTab === 'airports'
        ? selectedDim === 'dest'
          ? chosenDestinations
          : chosenOrigins
        : []
  const data = selectDimensions(fullData, selectedDim, selected)
  const tab = params.get('tab') || 'pulse',
    t = data.totals as Row,
    p = (data.profile || {}) as Row,
    rankings = data.rankings as Record<string, Row[]>,
    dim = params.get('stream_airport') === 'dest' ? 'dest' : 'origin'
  const [drawer, setDrawer] = useState<Row | null>(null),
    [clock, setClock] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const routes = arr(rankings.origin_dest),
    carriers = sorted(arr(rankings.carrier)),
    airports = sorted(arr(rankings[dim])),
    distribution = (p.distribution || {}) as Row,
    hd = adv.histogram(distribution.complete ? arr(distribution.bins) : [])
  const choose = (row: Row) => setDrawer(row),
    reference = `Full-window reference · ${meta.source} · ${utc(meta.window_start)} · independent of KPI dimension filters`
  const metric = params.get('stream_metric') || 'flights',
    rowSet = tab === 'rank' ? carriers : tab === 'airports' ? airports : routes
  const stats = (p[tab === 'rank' ? 'carrier_distribution' : dim + '_distribution'] || {}) as Row
  const selection = (r: Row) => {
    const keys = tab === 'rank' ? ['carrier'] : tab === 'airports' ? [dim] : ['origin', 'dest']
    update({
      scope: tab === 'rank' ? 'carrier' : tab === 'airports' ? dim : 'origin_dest',
      carrier: undefined,
      origin: undefined,
      dest: undefined,
      ...Object.fromEntries(keys.map((k) => [k, String(r[k])])),
      window: undefined,
    })
  }
  const status = data.ingestion,
    matching =
      status?.source === meta.source && (!status.pipeline || status.pipeline === meta.pipeline)
  const s = matching ? status : null,
    active = !!s && !s.overdue && ['waiting', 'polling', 'starting'].includes(s.state)
  const stateNames: Record<string, string> = {
    waiting: 'Waiting for next poll',
    polling: 'Collecting',
    starting: 'Starting',
    stopped: 'Collection stopped',
    paused: 'Paused',
    blocked: 'Source needs attention',
    quota_wait: 'Waiting for budget reset',
    unknown: 'Status unavailable',
  }
  const eta = s?.next_poll_at
    ? Math.max(0, Math.ceil((Date.parse(s.next_poll_at) - clock) / 60000))
    : null
  return (
    <>
      <Selection params={params} update={update} stream />
      {['rank', 'airports'].includes(tab) && (
        <DimensionPicker
          label={
            tab === 'rank'
              ? 'Compare airlines'
              : `Compare ${dim === 'origin' ? 'departure' : 'destination'} airports`
          }
          options={arr(fullData.rankings?.[selectedDim]).map((r) => String(r[selectedDim] || ''))}
          selected={selected}
          onChange={
            tab === 'rank'
              ? setChosenCarriers
              : dim === 'origin'
                ? setChosenOrigins
                : setChosenDestinations
          }
        />
      )}
      <CommandKPIs totals={t} rows={arr(data.series)} stream />
      <div className="signal-strip">
        <span className={'status-dot ' + (active ? 'active' : '')} />
        <strong>{meta.source === 'aviationstack' ? 'AviationStack' : 'SIMULATED'}</strong>
        <span role="status">
          {s?.overdue ? 'Source update overdue' : stateNames[s?.state || 'unknown'] || 'Unknown'}
        </span>
        <span className="signal-right">Aggregate: {utc(meta.latest_ingested_at)}</span>
        <Sheet
          title="Source & Collection Session"
          trigger={
            <Button size="icon" variant="ghost" aria-label="Collection information">
              <Info />
            </Button>
          }
        >
          <IngestionInfo data={data} meta={meta} />
        </Sheet>
      </div>
      <div className="window-heading">
        <div>
          <p className="eyebrow">OBSERVED WINDOW · UTC</p>
          <h2>
            {utc(meta.window_start)} → {utc(meta.window_end)}
          </h2>
        </div>
        <span className="source-tag">
          {meta.scope || 'all'} · {fmt(t.dep_n)} delay samples
        </span>
      </div>
      {tab === 'airports' && (
        <div className="command-switch" role="group" aria-label="Airport direction">
          <Button
            aria-pressed={dim === 'origin'}
            onClick={() =>
              update({
                stream_airport: 'origin',
                scope: 'origin',
                origin: undefined,
                dest: undefined,
                carrier: undefined,
                window: undefined,
              })
            }
          >
            Origin · departures
          </Button>
          <Button
            aria-pressed={dim === 'dest'}
            onClick={() =>
              update({
                stream_airport: 'dest',
                scope: 'dest',
                origin: undefined,
                dest: undefined,
                carrier: undefined,
                window: undefined,
              })
            }
          >
            Destination · arrivals
          </Button>
          <span className="compact-note">
            Delay always refers to departure, including destination groups.
          </span>
        </div>
      )}
      {['pulse', 'airports', 'network'].includes(tab) && (
        <div className="command-stage">
          <MapHero
            data={data}
            caption={reference}
            onSelect={choose}
            airportDimension={tab === 'airports' ? dim : undefined}
            metric={params.get('map_metric') || 'delay15_rate'}
          />
          <aside className="insight-rail">
            {tab === 'pulse' ? (
              <Severity t={t} stream />
            ) : (
              <Rank
                rows={rowSet.map((r) => ({ ...r, route: `${r.origin} → ${r.dest}` }))}
                dim={tab === 'airports' ? dim : 'route'}
                title={
                  tab === 'airports'
                    ? 'Top ' + (dim === 'origin' ? 'Origin' : 'Destination')
                    : 'Observed Routes'
                }
                onSelect={choose}
              />
            )}
            <Coverage t={t} />
          </aside>
        </div>
      )}
      {tab === 'pulse' && (
        <>
          <div className="command-bottom">
            <DelaySegments totals={t} stream />
            <CoverageBullet totals={t} />
            <Plot
              title="Observation Pulse"
              kicker="S03 · UTC"
              rows={arr(data.series).filter((r) => num(r.flights) !== null)}
              option={cc.sparse(arr(data.series), metric)}
              height={255}
              note="Each point is one observation window. Gaps are not connected and counts are not added into unique flights."
            />
            <Plot
              title="Departure Delay"
              kicker="S06 · 5-MINUTE BINS"
              rows={hd.rows}
              option={hd.option}
              height={255}
              note={`Tail <−60: ${fmt(distribution.below_range)}; ≥240: ${fmt(distribution.above_range)}. Drawn only when all group supplements are available.`}
            />
            <ObservationCalendar daily={arr(p.daily)} />
          </div>
          <details className="command-explore">
            <summary>UTC Hours &amp; Observation Seasonality · S04/S05</summary>
            <Plot
              title="Sample Size by Hour"
              kicker="MEAN / MIN / MAX"
              rows={arr(p.hourly)}
              option={observationRange(arr(p.hourly))}
              note="Mean and min/max across observed windows, not hourly traffic for the entire market."
            />
          </details>
        </>
      )}
      {tab === 'airports' && (
        <>
          <Reference>{reference}</Reference>
          <div className="command-bottom">
            <Plot
              title="Airport Share"
              kicker="S10 · OBSERVED SAMPLE"
              rows={airports}
              option={cc.tree(airports, dim)}
              height={270}
              note="Area = flights in one window/group, not market-wide share."
            />
            <Plot
              title="Airport Performance"
              kicker="S11 · DEPARTURE DELAY"
              rows={airports}
              option={cc.bubble(airports, dim, true)}
              height={270}
              note="Flights × mean positive delay; size = dep_n, color = cancellation rate."
            />
            <Distribution profile={stats} dim="group" stream title="Delay by Airport" />
          </div>
          <details className="command-explore">
            <summary>Hierarchy &amp; Delay Severity · S13/S14</summary>
            <div className="chart-grid">
              <Plot
                title="Airport Activity across Windows"
                kicker="S15 · OBSERVED UTC WINDOWS"
                rows={arr(p[dim + '_timeline'])}
                option={cc.heat(arr(p[dim + '_timeline']), 'period', dim, 'flights')}
                height={420}
                note="One cell per observed airport/window. Missing windows remain blank; counts are not interpolated or summed into unique flights."
              />
              <Plot
                title="State · Airport · Airline"
                kicker="S13 · ORIGIN"
                rows={arr(dim === 'origin' ? p.hierarchy : p.dest_hierarchy)}
                option={adv.sunburst(
                  adv.hierarchy(arr(dim === 'origin' ? p.hierarchy : p.dest_hierarchy)),
                )}
                note="Uses the correct origin/destination direction, reference state lookup, and airline × airport in the same window."
              />
              <Plot
                title="Delay Severity by Airport"
                kicker="S14 · SAMPLE COUNTS"
                rows={severityRows(airports, dim)}
                option={cc.heat(severityRows(airports, dim), 'severity', 'airport', 'n')}
                note="The <15 / 15–59 / ≥60 groups do not overlap; missing samples are not set to zero."
              />
            </div>
          </details>
        </>
      )}
      {tab === 'rank' && (
        <>
          <div className="command-stage">
            <Plot
              title="Observed Airline Share"
              kicker="S16 · FULL WINDOW"
              rows={carriers}
              option={cc.tree(carriers, 'carrier')}
              height={430}
              onSelect={choose}
              note={reference}
            />
            <aside className="insight-rail">
              <Rank
                rows={carriers}
                dim="carrier"
                title="Most-Observed Airlines"
                onSelect={choose}
              />
              <Coverage t={t} />
            </aside>
          </div>
          <Reference>{reference}</Reference>
          <div className="command-bottom">
            <Distribution profile={stats} dim="group" stream title="Delay by Airline" />
            <Plot
              title="Performance Profile"
              kicker="S18 · 0–100% SCALE"
              rows={carriers}
              option={cc.parallel(carriers, 'carrier', true)}
              height={270}
              note="Departure OTP, coverage, 1−severe60/dep_n, 1−cancel_rate. Zero denominators stay blank."
            />
            <Plot
              title="Airlines across Windows"
              kicker="S19 · SPARSE DOTS"
              rows={arr(p.carrier_timeline)}
              option={carrierDots(arr(p.carrier_timeline))}
              height={270}
              note="Each point is one carrier/window. ThemeRiver does not bridge 12-hour collection gaps."
            />
          </div>
        </>
      )}
      {tab === 'network' && (
        <>
          <Reference>{reference}</Reference>
          <div className="command-bottom">
            <Plot
              title="Route Matrix"
              kicker="S22 · FLIGHTS / WINDOW"
              rows={routes.slice(0, 60)}
              option={cc.heat(routes.slice(0, 60), 'dest', 'origin', 'flights')}
              height={290}
              note="Directed routes within one UTC window; missing cells are not treated as zero."
            />
            <Plot
              title="Airport · Airline · Destination"
              kicker="S21 · OBSERVED FLIGHTS"
              rows={arr(rankings.carrier_origin_dest)}
              option={tripleSankey(arr(rankings.carrier_origin_dest))}
              height={290}
              note="Same source/pipeline/window. Top 60 records. Not connecting itineraries."
            />
            <Plot
              title="Route Delay Risk"
              kicker="S23 · DEPARTURE"
              rows={routes.map((r) => ({ ...r, route: `${r.origin} → ${r.dest}` }))}
              option={cc.bubble(
                routes.map((r) => ({ ...r, route: `${r.origin} → ${r.dest}` })),
                'route',
                true,
              )}
              height={290}
              note="Mean positive delay; size = dep_n, color = cancellation rate. Not a risk forecast."
            />
          </div>
        </>
      )}
      {tab === 'quality' && <StreamHealth data={data} meta={meta} eta={eta} />}
      <Sheet
        title="Observation Details"
        open={!!drawer}
        onOpenChange={(open) => !open && setDrawer(null)}
      >
        {drawer && (
          <>
            <h3>
              {String(drawer.code || drawer.carrier || drawer.origin || 'Observation')}
              {drawer.dest ? ' → ' + drawer.dest : ''}
            </h3>
            <p className="compact-note">{reference}</p>
            <dl>
              {Object.entries(drawer)
                .filter(
                  ([k, v]) =>
                    typeof v !== 'object' &&
                    [
                      'code',
                      'name',
                      'carrier',
                      'origin',
                      'dest',
                      'flights',
                      'dep_n',
                      'on_time',
                      'delayed15',
                      'cancelled',
                      'diverted',
                      'delay15_rate',
                      'avg_dep_delay_pos',
                      'cancel_rate',
                      'movements',
                    ].includes(k),
                )
                .map(([k, v]) => (
                  <div className="detail-row" key={k}>
                    <dt>{LABELS[k] || k}</dt>
                    <dd>{fmt(v, k)}</dd>
                  </div>
                ))}
            </dl>
            {drawer.origin && drawer.dest && (
              <Plot
                title="Airline Share on Observed Route"
                kicker="S22 · ONE SOURCE / WINDOW"
                rows={arr(rankings.carrier_origin_dest).filter(
                  (r) => r.origin === drawer.origin && r.dest === drawer.dest,
                )}
                option={cc.tree(
                  arr(rankings.carrier_origin_dest).filter(
                    (r) => r.origin === drawer.origin && r.dest === drawer.dest,
                  ),
                  'carrier',
                )}
                height={340}
                note="Airline flight counts on this directed route in the selected window. Uses the joint carrier_origin_dest grain; no combination of unrelated marginals."
              />
            )}
            {!drawer.code && (
              <Button
                onClick={() => {
                  selection(drawer)
                  setDrawer(null)
                }}
              >
                <Funnel />
                Filter KPIs by selection
              </Button>
            )}
            <p className="compact-note">
              Map and rankings keep the full-window reference; KPIs/timeline/table follow the
              selected scope.
            </p>
          </>
        )}
      </Sheet>
    </>
  )
}
function severityRows(rows: Row[], dim: string): Row[] {
  return rows
    .filter(
      (r) =>
        Number(r.dep_n) > 0 &&
        ['on_time', 'delayed15', 'delayed60'].every((k) => num(r[k]) !== null),
    )
    .flatMap((r) => [
      { airport: r[dim], severity: '<15 min', n: r.on_time },
      { airport: r[dim], severity: '15–59 min', n: Number(r.delayed15) - Number(r.delayed60) },
      { airport: r[dim], severity: '≥60 min', n: r.delayed60 },
    ])
}
function observationRange(rows: Row[]): Option {
  return {
    legend: { bottom: 0, data: ['Min–max', 'Mean'] },
    xAxis: { type: 'category', data: rows.map((r) => r.period) },
    yAxis: axis('Flights / window'),
    series: [
      {
        type: 'bar',
        stack: 'range',
        silent: true,
        itemStyle: { color: 'transparent' },
        emphasis: { itemStyle: { color: 'transparent' } },
        data: rows.map((r) => r.min_flights),
      },
      {
        name: 'Min–max',
        type: 'bar',
        stack: 'range',
        barMaxWidth: 14,
        itemStyle: { color: '#275579' },
        data: rows.map((r) => Number(r.max_flights) - Number(r.min_flights)),
      },
      {
        name: 'Mean',
        type: 'scatter',
        symbolSize: 9,
        itemStyle: { color: '#38bdf8' },
        data: rows.map((r) => r.mean_flights),
      },
    ],
  }
}

function carrierDots(rows: Row[]): Option {
  return {
    legend: { bottom: 0, type: 'scroll' },
    xAxis: { type: 'time', axisLabel: { hideOverlap: true } },
    yAxis: axis('Flights / window'),
    series: [...new Set(rows.map((r) => String(r.carrier)))].slice(0, 10).map((name) => ({
      name,
      type: 'scatter',
      symbolSize: 6,
      data: rows.filter((r) => r.carrier === name).map((r) => [r.period, r.flights]),
    })),
  }
}
function StreamHealth({ data, meta, eta }: { data: Dataset; meta: Meta; eta: number | null }) {
  const s = data.ingestion,
    matching = s?.source === meta.source && (!s.pipeline || s.pipeline === meta.pipeline),
    used = matching ? num(s?.requests_used) : null,
    cap = matching ? num(s?.session_request_budget) : null,
    p = (data.profile || {}) as Row,
    d = (p.distribution || {}) as Row
  return (
    <>
      <div className="command-health-grid">
        <Card title="Project API Budget" code="S24">
          <div className="budget-total">
            {fmt(used)} <small>/ {fmt(cap)} requests</small>
          </div>
          {cap !== null && cap > 0 && used !== null ? (
            <progress max={cap} value={used} aria-label="Requests used" />
          ) : (
            <p>No budget matches this source/pipeline.</p>
          )}
          <p className="compact-note">
            {s?.budget_period || 'Per session'} · project limit, not the account quota.
          </p>
        </Card>
        <Card title="Collection Schedule" code="S25">
          <div className="budget-total">
            {eta === null ? '—' : eta > 0 ? `${Math.floor(eta / 60)}h ${eta % 60}m` : 'Due now'}
          </div>
          <p className="compact-note">Next poll: {utc(matching ? s?.next_poll_at : undefined)}</p>
          <p className="compact-note">
            Source interval: {matching ? fmt(s?.interval_seconds) : '—'} seconds · UI checks every
            10 seconds.
          </p>
        </Card>
        <Card title="Distribution Supplement" code="S26">
          <div className="budget-total">
            {fmt(d.available_groups)} <small>/ {fmt(d.expected_groups)} groups</small>
          </div>
          <span className="source-tag">{d.complete ? 'COMPLETE' : 'INCOMPLETE'}</span>
          <p className="compact-note">
            Quartiles or histograms are not inferred for missing groups.
          </p>
        </Card>
      </div>
      <div className="command-stage">
        <Card title="Source & Status" code="S08 / S25">
          <IngestionInfo data={data} meta={meta} />
        </Card>
        <aside className="insight-rail">
          <Card title="KPI Read Quality" code="S26">
            <dl>
              <dt>Read</dt>
              <dd>{fmt(meta.read)}</dd>
              <dt>Invalid</dt>
              <dd>{fmt(meta.invalid)}</dd>
              <dt>Legacy</dt>
              <dd>{fmt(data.details?.legacy_count)}</dd>
              <dt>Read limit</dt>
              <dd>{meta.truncated ? 'Limit reached' : 'Within limit'}</dd>
            </dl>
          </Card>
          <Card title="Available Data" code="S27–S32">
            <p className="compact-note">
              The table below shows the current aggregate revisions. Revision history, individual
              flight events, arrival KPIs and Kafka telemetry require additional sinks/APIs.
            </p>
          </Card>
        </aside>
      </div>
    </>
  )
}
function AirlineChanges({ rows, year }: { rows: Row[]; year: number }) {
  const months = new Set(rows.filter((r) => Number(r.year) === year).map((r) => Number(r.month)))
  const current = rows.filter((r) => Number(r.year) === year),
    previous = rows.filter((r) => Number(r.year) === year - 1 && months.has(Number(r.month)))
  const carriers = [...new Set(current.map((r) => String(r.carrier)))]
  const changes: Row[] = carriers.flatMap((carrier) => {
    const a = current.filter((r) => r.carrier === carrier),
      b = previous.filter((r) => r.carrier === carrier)
    if (
      new Set(a.map((r) => r.month)).size !== months.size ||
      new Set(b.map((r) => r.month)).size !== months.size
    )
      return []
    const x = rateSummary(a),
      y = rateSummary(b)
    return [
      {
        carrier,
        flights: x.flights,
        otp_change_pp:
          num(x.otp_scheduled) !== null && num(y.otp_scheduled) !== null
            ? (Number(x.otp_scheduled) - Number(y.otp_scheduled)) * 100
            : null,
        cancel_change_pp:
          num(x.cancel_rate) !== null && num(y.cancel_rate) !== null
            ? (Number(x.cancel_rate) - Number(y.cancel_rate)) * 100
            : null,
      },
    ]
  })
  const top = sorted(changes).slice(0, 12)
  return (
    <Plot
      title="Year-over-Year Change by Airline"
      kicker={`H16 · ${year - 1} → ${year} · PERCENTAGE POINTS`}
      rows={top}
      option={{
        legend: { bottom: 0 },
        xAxis: axis('Change · percentage points'),
        yAxis: { type: 'category', data: top.map((r) => r.carrier) },
        series: [
          {
            type: 'bar',
            name: 'OTP scheduled',
            barWidth: 2,
            data: top.map((r) => r.otp_change_pp),
          },
          {
            type: 'bar',
            name: 'Cancellation rate',
            barWidth: 2,
            barGap: '-100%',
            data: top.map((r) => r.cancel_change_pp),
          },
          {
            type: 'scatter',
            name: 'OTP scheduled',
            symbolSize: 9,
            data: top.map((r) => r.otp_change_pp),
          },
          {
            type: 'scatter',
            name: 'Cancellation rate',
            symbolSize: 9,
            data: top.map((r) => r.cancel_change_pp),
          },
        ],
      }}
      note="Only airlines with all matching months in both years; rates use total counts. Q1 2026 is not compared with full-year 2025."
    />
  )
}
