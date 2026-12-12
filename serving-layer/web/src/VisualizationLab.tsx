import { lazy, Suspense, useState } from 'react'
import { DimensionPicker, selectDimensions } from './components/DimensionPicker'
import { FlightAnalytics } from './components/ChecklistCharts'
import { useSearchParams, Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Chart, axis, bars, sankey } from './components/Chart'
import * as advanced from './components/AdvancedCharts'
import { Select, Tabs, Empty } from './pages'
import { Button } from './components/ui/button'
import { Sheet } from './components/ui/dialog'
import { Info } from '@phosphor-icons/react'
import { request, fmt, num, utc, COLORS, type Row } from './data'
const RouteMap = lazy(() => import('./components/RouteMap'))

const VIEWS: [string, string][] = [
  ['geography', 'Geography & Hierarchy'],
  ['airlines', 'Airlines'],
  ['airports', 'Airports'],
  ['network', 'Network'],
  ['delay', 'Delay Distribution'],
  ['flights', 'Flight Analytics'],
  ['quality', 'ETL & Quality'],
  ['system', 'Storage & Monitoring'],
]
const CATALOG = [
  [
    'Flight Route / Arc Map',
    'Geography, Network',
    'Directed routes + airport coordinates; not aircraft GPS',
  ],
  ['Heatmap', 'ETL, Streaming', 'Missing values by field/year; Streaming routes and windows'],
  ['Sankey', 'Network, ETL', 'Route flows or raw → valid → clean, using measured counts only'],
  ['Treemap', 'Airlines, Storage', 'Flight share or actual byte counts'],
  ['Box Plot', 'Delay Distribution', 'M2 Q1, median, Q3 and whiskers; not inferred from averages'],
  ['Bubble', 'Airports', 'Traffic × mean delay, delay sample size, cancellation-rate color'],
  [
    'Network Graph',
    'Network',
    '12 major airports within the selected routes; no inferred PageRank',
  ],
  [
    'Calendar Heatmap',
    'Geography & Hierarchy',
    'Cancellation rate by actual day in the selected year',
  ],
  [
    'Sunburst',
    'Geography & Hierarchy',
    'State → origin airport → airline; labeled grouping of smaller categories',
  ],
  ['Streamgraph / ThemeRiver', 'Airlines', 'Monthly airline traffic within published coverage'],
  [
    'Parallel Coordinates',
    'Airports',
    'Traffic, mean delay, delay/cancellation rates, sample coverage',
  ],
  ['Chord Diagram', 'Network', 'Airport traffic connections; the subset is labeled'],
  ['Radar', 'Airlines', 'Three airlines, five 0–100% rate KPIs; not a safety assessment'],
  [
    'Waterfall',
    'ETL & Quality',
    'Raw → required fields valid → clean; classification of differences requires logs',
  ],
  [
    '3D Hexagon Map',
    'Geography · choose the 3D Hexagon layer',
    'Airport coordinates weighted by departures + arrivals; not GPS',
  ],
  ['Gauge', 'Storage & Monitoring', 'HDFS storage measured at profiling time'],
  ['Histogram', 'Delay Distribution', 'Flight delay counts in 5-minute bins from M2 histograms'],
  [
    'Violin',
    'Delay Distribution',
    'Approximate density from histograms, Gaussian bandwidth 10 minutes',
  ],
  [
    'Area / Line / Bar / Stacked',
    'Airlines, Monitoring, Streaming',
    'Time series and comparisons in actual units',
  ],
  [
    'Storage Timeline / Compression',
    'Storage & Monitoring',
    'MongoDB since monitoring started; CSV/Parquet bytes by year',
  ],
  [
    'Pipeline Graph',
    'Storage & Monitoring',
    'Architecture diagram; only evidence-backed status is reported',
  ],
  [
    'KPI Cards / Event Table',
    'Business views, Streaming',
    'Window aggregate tables; individual flight events are not fabricated',
  ],
]

function TreeList({ nodes }: { nodes: advanced.TreeNode[] }) {
  const total = (n: advanced.TreeNode): number =>
    n.value ?? (n.children || []).reduce((s, c) => s + total(c), 0)
  return (
    <ul className="hierarchy-list">
      {nodes.map((n, i) => (
        <li key={n.name + i}>
          {n.children ? (
            <details>
              <summary>
                {n.name} · {fmt(total(n))}
              </summary>
              <TreeList nodes={n.children} />
            </details>
          ) : (
            <span>
              {n.name} · {fmt(n.value)}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export default function VisualizationLab({ snapshot }: { snapshot?: string | null }) {
  const [chosenCarriers, setChosenCarriers] = useState<string[]>([])
  const [chosenAirports, setChosenAirports] = useState<string[]>([])
  const [params, setParams] = useSearchParams()
  const update = (values: Record<string, string | undefined>) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        Object.entries(values).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
        return next
      },
      { replace: true },
    )
  const view = VIEWS.some(([v]) => v === params.get('view')) ? params.get('view')! : 'geography'
  const filters = new URLSearchParams()
  for (const key of ['year', 'airport']) if (params.get(key)) filters.set(key, params.get(key)!)
  const query = useQuery({
    queryKey: ['visualizations', snapshot, filters.toString()],
    queryFn: ({ signal }) => request('visualizations?' + filters, signal),
    placeholderData: keepPreviousData,
    staleTime: 60000,
  })
  const monitor = useQuery({
    queryKey: ['visualization-monitor'],
    queryFn: ({ signal }) => request('visualizations/monitoring', signal),
    enabled: view === 'system',
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  })
  const fullData = query.data?.data,
    dimension = view === 'airlines' ? 'carrier' : 'origin',
    data = fullData
      ? selectDimensions(
          fullData,
          dimension,
          view === 'airlines' ? chosenCarriers : view === 'airports' ? chosenAirports : [],
        )
      : undefined,
    meta = query.data?.meta
  const profile = (data?.profile || {}) as Row,
    details = (data?.details || {}) as Row
  const array = (key: string): Row[] => (Array.isArray(profile[key]) ? (profile[key] as Row[]) : [])
  const airports = (data?.series || []) as Row[],
    carriers = [...((data?.share || []) as Row[])].sort(
      (a, b) => Number(b.flights) - Number(a.flights),
    )
  const routes = (data?.comparison || []) as Row[],
    monthly = (data?.yearly || []) as Row[]
  const year = Number(details.year) || Number(params.get('year')) || 2025
  const tree = advanced.hierarchy(array('hierarchy'))
  const variable = params.get('var') === 'dep' ? 'dep' : 'arr'
  const hist = array('histogram').filter((r) => r.var === variable)
  const center = params.get('range') !== 'full',
    shownHist = center
      ? hist.filter((r) => Number(r.bucket) >= -60 && Number(r.bucket) < 240)
      : hist
  const histogram = advanced.histogram(shownHist)
  const boxes = array('boxes')
    .filter((r) => r.var === variable && r.population === 'all')
    .sort((a, b) => Number(b.n) - Number(a.n))
    .slice(0, 10)
  const quality = array('quality')[0],
    raw = array('raw')[0],
    hdfs = (profile.hdfs || {}) as Row
  const validETL =
    quality &&
    raw &&
    Number(raw.raw) >= Number(raw.valid_required) &&
    Number(raw.valid_required) >= Number(quality.clean)
  const observed = (monitor.data?.data.profile?.monitoring || array('monitoring')) as Row[]
  const latest = observed.at(-1)
  const storage: Row[] = array('storage').map((r) => ({
    ...r,
    csv_mib: Number(r.csv_bytes) / 2 ** 20,
    parquet_mib: Number(r.parquet_bytes) / 2 ** 20,
  }))
  const renderMap = (hex = false) => (
    <Suspense fallback={<div className="skeleton chart-skeleton" />}>
      <RouteMap
        key={hex ? 'hex' : 'route'}
        initialMode={hex ? 'hex' : 'routes'}
        edges={(data?.map_edges || []) as Row[]}
        nodes={(data?.map_nodes || []) as Row[]}
        onSelect={(r) => update({ airport: String(r.code || r.origin) })}
      />
    </Suspense>
  )

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">AIR TRAFFIC · VISUAL INTELLIGENCE</p>
          <h1>Advanced Analytics</h1>
          <p className="hero-display">Explore every connection.</p>
          <p className="page-description">
            Views from the design document, connected to actual M2 aggregates and operational data.
          </p>
        </div>
        <div className="page-actions">
          <Button
            onClick={() => {
              query.refetch()
              if (view === 'system') monitor.refetch()
            }}
          >
            Refresh analysis
          </Button>
        </div>
      </section>
      <div className="panel lab-toolbar">
        <Select
          label="Analysis year"
          value={String(year)}
          options={data?.options?.years || [String(year)]}
          onChange={(v) => update({ year: v, airport: undefined })}
        />
        <span className="badge">BTS · {year}</span>
        <Sheet
          title="Analysis Information"
          trigger={
            <Button size="icon" variant="ghost" aria-label="Analysis Information">
              <Info />
            </Button>
          }
        >
          <p>Snapshot {meta?.snapshot_id || '—'}</p>
          {(meta?.warnings || []).map((w) => (
            <p key={w}>{w}</p>
          ))}
          <p>
            Charts use M2 aggregates for the selected year. Sources and methodology are available in
            each chart's information panel.
          </p>
        </Sheet>
      </div>
      <Tabs value={view} options={VIEWS} onChange={(v) => update({ view: v })} />
      {['airlines', 'airports'].includes(view) && (
        <DimensionPicker
          label={view === 'airlines' ? 'Compare airlines' : 'Compare departure airports'}
          options={((view === 'airlines' ? fullData?.share : fullData?.series) || []).map((r) =>
            String(r[dimension] || ''),
          )}
          selected={view === 'airlines' ? chosenCarriers : chosenAirports}
          onChange={view === 'airlines' ? setChosenCarriers : setChosenAirports}
        />
      )}
      {query.error && (
        <p className="warning" role="alert">
          {query.error.message}
        </p>
      )}
      {query.isPending ? (
        <div className="skeleton chart-skeleton" />
      ) : !meta?.snapshot_id ? (
        <Empty>No M2 snapshot has been published.</Empty>
      ) : (
        <div className={query.isPlaceholderData ? 'dataset updating' : 'dataset'}>
          {view === 'flights' && <FlightAnalytics profile={profile} />}
          {view === 'geography' && (
            <>
              {renderMap()}
              <div className="chart-grid">
                <Chart
                  title="Daily Cancellation Calendar"
                  kicker="CALENDAR HEATMAP"
                  option={advanced.calendar(array('calendar'), year)}
                  rows={array('calendar')}
                  height={340}
                  note="Color = cancelled / flights by day. Out-of-coverage or missing days stay blank, not 0%."
                />
                <Chart
                  title="State → Airport → Airline"
                  kicker="SUNBURST HIERARCHY"
                  option={advanced.sunburst(tree)}
                  rows={array('hierarchy')}
                  height={400}
                  note="Up to 8 states, 5 airports/state and 4 airlines/airport; smaller groups are labeled and pooled to preserve flights. Full selected-year data, different from the 150-route map subset."
                />
              </div>
              <section className="panel quality-panel">
                <h2>Text Hierarchy</h2>
                <p className="muted">
                  Use Enter/Space to expand each state and airport. Uses the same hierarchy as
                  Sunburst.
                </p>
                <TreeList nodes={tree} />
              </section>
            </>
          )}
          {view === 'airlines' && (
            <>
              <Chart
                title="Airline Traffic over Time"
                kicker="STREAMGRAPH · THEMERIVER"
                option={advanced.river(monthly)}
                rows={monthly}
                height={380}
                note="Five busiest airlines + Other. Only months with coverage are drawn; flow width reflects traffic and boundaries are interpolated for presentation."
              />
              <div className="chart-grid">
                <Chart
                  title="Normalized KPI Profile"
                  kicker="AIRLINE RADAR"
                  option={advanced.radar(carriers)}
                  rows={carriers.slice(0, 3)}
                  height={400}
                  note="Three busiest airlines. Axes use 0–100%: on time, not cancelled, sample coverage, below 15-minute delay and below 60-minute delay. Rates have separate denominators; not safety scores."
                />
                <Chart
                  title="Airline Traffic Share"
                  kicker="AIRLINE TREEMAP"
                  option={{
                    tooltip: { trigger: 'item' },
                    series: [
                      {
                        type: 'treemap',
                        roam: false,
                        nodeClick: false,
                        breadcrumb: { show: false },
                        label: { color: '#090e1c', formatter: '{b}\n{c}' },
                        data: carriers.map((r, i) => ({
                          name: r.carrier,
                          value: r.flights,
                          itemStyle: { color: COLORS[i % COLORS.length] },
                        })),
                      },
                    ],
                  }}
                  rows={carriers}
                  height={400}
                  note="Area is proportional to flights in the selected snapshot/year. Not mixed with Streaming observations."
                />
              </div>
              <Link to="/distributions?grain=year_carrier">Explore Airline Box Plots →</Link>
            </>
          )}
          {view === 'airports' && (
            <>
              <Chart
                title="Airport Parallel Coordinates"
                kicker="PARALLEL COORDINATES"
                option={advanced.parallel(
                  [...airports].sort((a, b) => Number(b.flights) - Number(a.flights)),
                )}
                rows={airports}
                height={420}
                note="20 busiest origin airports; each axis has its own units. Rates use valid denominators. Drag along an axis to select a range; missing records are excluded, not set to zero."
              />
              <div className="chart-grid">
                <Chart
                  title="Airport Traffic × Delay"
                  kicker="AIRPORT PERFORMANCE BUBBLES"
                  option={{
                    tooltip: { trigger: 'item' },
                    xAxis: axis('Flights'),
                    yAxis: axis('Mean arrival delay · min'),
                    series: [
                      {
                        type: 'scatter',
                        data: airports
                          .filter((r) => num(r.avg_arr_delay_net) !== null)
                          .map((r) => ({
                            name: r.origin,
                            value: [r.flights, r.avg_arr_delay_net, r.arr_n],
                            itemStyle: {
                              color: Number(r.cancel_rate) > 0.03 ? COLORS[3] : COLORS[1],
                            },
                          })),
                        symbolSize: (v: number[]) => Math.min(45, 5 + Math.sqrt(v[2]) / 30),
                        label: { show: false },
                        emphasis: { label: { show: true, formatter: '{b}', color: '#edf2ff' } },
                      },
                    ],
                  }}
                  rows={airports}
                  height={400}
                  note="X: flights; Y: mean arrival delay including negative values; size: arr_n; pink for cancellation rate >3%, blue for ≤3%. Route counts by airport are unavailable at this grain and are not used for size."
                />
                <Chart
                  title="Busiest Origin Airports"
                  kicker="AIRPORT COMPARISON"
                  option={bars(
                    [...airports]
                      .sort((a, b) => Number(b.flights) - Number(a.flights))
                      .slice(0, 12),
                    'origin',
                    'flights',
                    true,
                  )}
                  rows={airports}
                  height={400}
                  note="Departure counts; arrivals are not added to origin statistics. Use the map for the arrival/departure network."
                />
              </div>
            </>
          )}
          {view === 'network' && (
            <>
              <div className="panel lab-toolbar">
                <Select
                  label="Airports in the Network"
                  value={params.get('airport') || ''}
                  options={[
                    ['', 'Full network'],
                    ...(data?.options?.airport || []).map((c) => [c, c] as [string, string]),
                  ]}
                  onChange={(v) => update({ airport: v || undefined })}
                />
                <p className="muted">
                  Selecting an airport on the map updates Chord, Network Graph and Sankey in this
                  tab.
                </p>
              </div>
              {renderMap()}
              <div className="chart-grid">
                <Chart
                  title="Airport Traffic Connections"
                  kicker="CHORD DIAGRAM"
                  option={advanced.network(routes, true)}
                  rows={routes}
                  height={460}
                  note="12 airports with the most endpoint movements within up to 150 selected routes; at most 80 routes with both endpoints in this set. Does not represent the full network outside this subset."
                />
                <Chart
                  title="Airport Network Structure"
                  kicker="NETWORK GRAPH"
                  option={advanced.network(routes)}
                  rows={routes}
                  height={460}
                  note="Nodes are airports; links are directed routes. Node size reflects endpoint movements within the subset. The circular layout supports network reading; it is not geography or PageRank."
                />
              </div>
              <Chart
                title="Flight Distribution between Airports"
                kicker="ROUTE SANKEY"
                option={sankey(routes)}
                rows={routes.slice(0, 20)}
                height={430}
                note="20 busiest routes in the filtered network. Origin → Airline → Destination flows are not constructed without a table at that joint grain."
              />
            </>
          )}
          {view === 'delay' && (
            <>
              <div className="panel lab-toolbar">
                <Select
                  label="Advanced delay type"
                  value={variable}
                  options={[
                    ['arr', 'Arrivals'],
                    ['dep', 'Departure'],
                  ]}
                  onChange={(v) => update({ var: v })}
                />
                <Select
                  label="Histogram range"
                  value={center ? 'center' : 'full'}
                  options={[
                    ['center', '−60 to below 240 min'],
                    ['full', 'Full distribution'],
                  ]}
                  onChange={(v) => update({ range: v })}
                />
              </div>
              {!hist.length ? (
                <Empty>
                  No histogram supplement matches the snapshot. See the visualization metrics export
                  guide.
                </Empty>
              ) : (
                <>
                  <Chart
                    title="Delay Distribution in 5-Minute Bins"
                    kicker="FLIGHT DELAY HISTOGRAM"
                    option={histogram.option}
                    rows={histogram.rows}
                    height={380}
                    zoom
                    note={`${center ? 'Only range [−60,240) minutes is drawn; ' : 'All bins with samples; '}${fmt(hist.reduce((s, r) => s + Number(r.n), 0))} valid samples across the full distribution. Negative values mean early arrival/departure; zoom to inspect each bin.`}
                  />
                  <Chart
                    title="Airline Delay Distribution Shape"
                    kicker="VIOLIN PLOT"
                    option={advanced.violin(hist)}
                    rows={hist}
                    height={430}
                    note="Five airlines with the largest samples; approximate Gaussian KDE from 5-minute bins, bandwidth 10 minutes. Range [−60,240]; each violin's width is normalized separately and does not indicate sample size. Out-of-range tails remain in total samples."
                  />
                </>
              )}
              <Chart
                title="Airline Delay Quartiles"
                kicker="BOX PLOT"
                option={{
                  tooltip: { trigger: 'item' },
                  xAxis: { type: 'category', data: boxes.map((r) => r.carrier) },
                  yAxis: axis('Minutes'),
                  series: [
                    {
                      type: 'boxplot',
                      data: boxes.map((r) => [r.whisker_low, r.q1, r.median, r.q3, r.whisker_high]),
                      itemStyle: { color: '#879dff33', borderColor: COLORS[0] },
                    },
                  ],
                }}
                rows={boxes}
                height={380}
                note="10 airlines with the largest samples; Q1/median/Q3 and whiskers from published box_year_carrier data. Outlier counts are available in Delay Distribution."
              />
            </>
          )}
          {view === 'quality' && (
            <>
              <p className="notice">
                Profiling reads existing HDFS data and applies the ETL required-field rules to
                measure record counts; clean data is not rewritten. Measured at{' '}
                {utc(details.profiled_at)}.
              </p>
              {!validETL ? (
                <Empty>
                  No profiling data, or raw/clean counts cannot be reconciled; rejected record
                  counts are not inferred.
                </Empty>
              ) : (
                <div className="chart-grid">
                  <Chart
                    title="Record Changes across ETL Steps"
                    kicker="WATERFALL CHART"
                    option={advanced.waterfall(raw, quality)}
                    rows={[raw, quality]}
                    height={380}
                    note="Raw − missing required fields − valid-to-clean difference = clean. Deduplication count is valid_required − clean from the same source snapshot; zero-sized steps are retained."
                  />
                  <Chart
                    title="Data Flow through Cleaning"
                    kicker="ETL SANKEY"
                    option={advanced.etlSankey(raw, quality)}
                    rows={[raw, quality]}
                    height={380}
                    note="Record counts are preserved at each node; zero branches have no width but remain in Waterfall/table data."
                  />
                </div>
              )}
              <Chart
                title="Missing Data by Field & Year"
                kicker="MISSING VALUE HEATMAP"
                option={advanced.missing(array('quality_all'))}
                rows={array('quality_all')}
                height={400}
                note="Null rate in clean data across all profiling years. Null delay may relate to cancellations/diversions and is not automatically an ETL error. Nulls are not replaced with zero."
              />
            </>
          )}
          {view === 'system' && (
            <>
              <p className="notice">
                HDFS/CSV/Parquet: snapshot at {utc(details.profiled_at)}. MongoDB: sampled every 15
                seconds while this tab is open; history starts with the first API sample.
              </p>
              {monitor.error && (
                <p className="warning" role="alert">
                  Unable to collect a new monitoring sample; retaining existing values.
                </p>
              )}
              <div className="chart-grid">
                <Chart
                  title="HDFS storage used"
                  kicker="HDFS CAPACITY GAUGE"
                  option={advanced.gauge(
                    Number(hdfs.capacity) > 0
                      ? (Number(hdfs.used) / Number(hdfs.capacity)) * 100
                      : null,
                  )}
                  rows={Object.keys(hdfs).length ? [hdfs] : []}
                  height={350}
                  note="DFS used / capacity from Hadoop FileSystem status at profiling time. This is not CPU/RAM or a continuous live measurement."
                />
                <Chart
                  title="MongoDB Operations Rate"
                  kicker="DATABASE THROUGHPUT"
                  option={advanced.monitoringLine(
                    observed,
                    [['ops_per_second', 'Operations / second']],
                    'Operations / second',
                  )}
                  rows={observed}
                  height={350}
                  zoom
                  note={`Server-wide opcounters differences over time, including monitoring operations; not Kafka events/second. The first sample has no rate. Latest: ${fmt(latest?.ops_per_second, 'ops_per_second')} ops/s.`}
                />
              </div>
              <Chart
                title="MongoDB Storage over Time"
                kicker="STORAGE TIMELINE"
                option={advanced.monitoringLine(
                  observed.map((r) => ({
                    ...r,
                    storage_mib: Number(r.storage_bytes) / 2 ** 20,
                    data_mib: Number(r.data_bytes) / 2 ** 20,
                  })),
                  [
                    ['storage_mib', 'Storage · MiB'],
                    ['data_mib', 'Logical data · MiB'],
                  ],
                  'MiB',
                )}
                rows={observed}
                zoom
                note="M5 database size from dbStats; up to 120 samples retained in API memory. New monitoring samples are not assigned historical data creation times."
              />
              <div className="chart-grid">
                <Chart
                  title="CSV vs Parquet by Year"
                  kicker="COMPRESSION COMPARISON"
                  option={{
                    tooltip: { trigger: 'axis' },
                    xAxis: { type: 'category', data: storage.map((r) => r.year) },
                    yAxis: axis('MiB'),
                    series: [
                      { type: 'bar', name: 'Raw CSV', data: storage.map((r) => r.csv_mib) },
                      {
                        type: 'bar',
                        name: 'Clean Parquet',
                        data: storage.map((r) => r.parquet_mib),
                      },
                    ],
                  }}
                  rows={storage}
                  height={360}
                  note="Logical file bytes from HDFS divided by 2^20. Raw CSV and clean Parquet differ in format/types/cleaning; the ratio does not measure codec compression alone. File bytes exclude replication."
                />
                <Chart
                  title="Storage Breakdown"
                  kicker="STORAGE TREEMAP"
                  option={{
                    tooltip: { trigger: 'item' },
                    series: [
                      {
                        type: 'treemap',
                        breadcrumb: { show: false },
                        roam: false,
                        nodeClick: false,
                        label: { color: '#edf2ff' },
                        data: [
                          {
                            name: 'CSV',
                            children: storage.map((r) => ({
                              name: String(r.year),
                              value: r.csv_bytes,
                            })),
                          },
                          {
                            name: 'Parquet',
                            children: storage.map((r) => ({
                              name: String(r.year),
                              value: r.parquet_bytes,
                            })),
                          },
                        ],
                      },
                    ],
                  }}
                  rows={storage}
                  height={360}
                  note="Format → year hierarchy; area reflects measured HDFS file bytes. Flight counts are not used as a storage proxy."
                />
              </div>
              <Chart
                title="System Processing Flow"
                kicker="PIPELINE GRAPH"
                option={{
                  tooltip: { trigger: 'item' },
                  legend: { show: false },
                  series: [
                    {
                      type: 'graph',
                      layout: 'none',
                      roam: true,
                      label: { show: true, color: '#edf2ff', position: 'bottom' },
                      symbolSize: 34,
                      data: [
                        { name: 'BTS', x: 0, y: 0 },
                        { name: 'HDFS', x: 130, y: 0 },
                        { name: 'Spark Batch', x: 280, y: 0 },
                        { name: 'AviationStack', x: 0, y: 130 },
                        { name: 'Kafka', x: 130, y: 130 },
                        { name: 'Spark Streaming', x: 280, y: 130 },
                        { name: 'MongoDB', x: 430, y: 65, itemStyle: { color: COLORS[1] } },
                        { name: 'FastAPI', x: 560, y: 65, itemStyle: { color: COLORS[1] } },
                        { name: 'React', x: 680, y: 65, itemStyle: { color: COLORS[1] } },
                      ],
                      links: [
                        ['BTS', 'HDFS'],
                        ['HDFS', 'Spark Batch'],
                        ['Spark Batch', 'MongoDB'],
                        ['AviationStack', 'Kafka'],
                        ['Kafka', 'Spark Streaming'],
                        ['Spark Streaming', 'MongoDB'],
                        ['MongoDB', 'FastAPI'],
                        ['FastAPI', 'React'],
                      ].map(([source, target]) => ({ source, target })),
                      edgeSymbol: ['none', 'arrow'],
                      lineStyle: { color: COLORS[0], width: 2 },
                    },
                  ],
                }}
                height={360}
                rows={[
                  {
                    M3_state: monitor.data?.data.ingestion?.state || data?.ingestion?.state,
                    latest_mongo_sample: latest?.period,
                    snapshot: meta.snapshot_id,
                  },
                ]}
                note="Architecture diagram, not an end-to-end health probe. Green confirms only that MongoDB/API/UI served this request; it does not prove Kafka/Spark are running. The serving contract has no Kafka throughput, CPU/RAM or Spark execution-time telemetry."
              />
            </>
          )}
          {view === 'catalog' && (
            <section className="panel quality-panel">
              <p className="eyebrow">PDF → DATA → VISUALIZATION</p>
              <h2>Chart Types in the Document</h2>
              <p>
                All 11 pages of US_Air_Traffic_Dashboard_Visualization.pdf were reviewed. PDF
                example values are not used as project data.
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Chart type</th>
                      <th>Location</th>
                      <th>Data &amp; Limitations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CATALOG.map(([name, place, note]) => (
                      <tr key={name}>
                        <td>{name}</td>
                        <td>{place}</td>
                        <td>{note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="notice">
                Every chart family has a presentation in the app. CPU/Kafka telemetry, individual
                Streaming flight delays and flight GPS examples in the PDF require additional data
                contracts; they cannot be inferred from window aggregates.
              </p>
            </section>
          )}
        </div>
      )}
    </>
  )
}
