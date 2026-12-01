import { useCallback, useEffect, useState, lazy, Suspense } from 'react'
import {
  Navigate,
  NavLink,
  Route,
  Routes,
  useParams,
  useSearchParams,
  useLocation,
} from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AirplaneTilt,
  ChartLine,
  Timer,
  MapPin,
  Path,
  Books,
  ChartBar,
  Broadcast,
  Database,
  ArrowsClockwise,
  List,
  SlidersHorizontal,
  ArrowLeft,
  ArrowRight,
  Funnel,
  WarningCircle,
  Info,
  DownloadSimple,
  MagnifyingGlass,
} from '@phosphor-icons/react'
import { Button } from './components/ui/button'
import { Sheet } from './components/ui/dialog'
import { DataTable, type Update } from './components/DataTable'
import { apiParams, request, SCOPES, STREAM_KEYS, utc, type Envelope, type Row } from './data'
import {
  DirectoryPage,
  Distributions,
  Empty,
  IngestionInfo,
  Overview,
  Ranking,
  RoutesPage,
  Select,
  StatusPage,
  StreamingPage,
  TimePage,
} from './pages'

const VisualizationLab = lazy(() => import('./VisualizationLab'))
const HistoricalCommand = lazy(() =>
  import('./components/CommandCenter').then((m) => ({ default: m.HistoricalCommand })),
)
const StreamingCommand = lazy(() =>
  import('./components/CommandCenter').then((m) => ({ default: m.StreamingCommand })),
)

const NAV = [
  {
    id: 'overview',
    label: 'Overview',
    icon: ChartLine,
    title: 'Air Traffic Overview',
    kicker: 'FLIGHT INTELLIGENCE',
    copy: 'Explore flight activity, operating performance and delays in BTS data.',
  },
  {
    id: 'time',
    label: 'Time & Seasonality',
    icon: Timer,
    title: 'Flight Activity over Time',
    kicker: 'TIME & SEASONALITY',
    copy: 'Explore hours, days and seasons with notable traffic or delays.',
  },
  {
    id: 'airlines',
    label: 'Airlines',
    icon: AirplaneTilt,
    title: 'Airline Performance',
    kicker: 'AIRLINE PERFORMANCE',
    copy: 'Compare airline size, punctuality and traffic share.',
  },
  {
    id: 'airports',
    label: 'Departure Airports',
    icon: MapPin,
    title: 'Airport Insights',
    kicker: 'AIRPORT INSIGHTS',
    copy: 'Track traffic and departure performance at each airport.',
  },
  {
    id: 'routes',
    label: 'Routes',
    icon: Path,
    title: 'Air Route Network',
    kicker: 'NETWORK EXPLORER',
    copy: 'Explore connections with interactive maps, route flows and delay analysis.',
  },
  {
    id: 'directory',
    label: 'Directory',
    icon: Books,
    title: 'Airline & Airport Directory',
    kicker: 'AVIATION DIRECTORY',
    copy: 'Explore profiles, destinations and connections across the aviation network.',
  },
  {
    id: 'distributions',
    label: 'Delay Distribution',
    icon: ChartBar,
    title: 'Understanding Delays',
    kicker: 'DELAY ANALYTICS',
    copy: 'Explore medians, interquartile ranges and outliers from M2 statistics.',
  },
  {
    id: 'streaming',
    label: 'Streaming',
    icon: Broadcast,
    title: 'Flight Monitor',
    kicker: 'REALTIME OBSERVATIONS',
    copy: 'Window-based AviationStack observations. Metrics change when the source provides new data.',
  },
  {
    id: 'status',
    label: 'Data & Operations',
    icon: Database,
    title: 'Data & Operations',
    kicker: 'DATA WORKSPACE',
    copy: 'Inspect the snapshot, data coverage and collection status serving this dashboard.',
  },
  {
    id: 'visualizations',
    label: 'Advanced Analytics',
    icon: ChartBar,
    title: 'Advanced Analytics',
    kicker: 'VISUAL INTELLIGENCE',
    copy: 'Charts from the visualization design.',
  },
]
function Navigation({
  collapsed = false,
  onNavigate,
  metadata,
}: {
  collapsed?: boolean
  onNavigate?: () => void
  metadata?: Envelope
}) {
  const location = useLocation(),
    [params] = useSearchParams(),
    stream = location.pathname === '/streaming'
  const tabs = [
    ['pulse', 'Overview', ChartLine],
    ['airports', 'Airports', MapPin],
    ['rank', 'Airlines', AirplaneTilt],
    ['network', 'Routes', Path],
    ['quality', 'Stream Health', Database],
  ] as const
  const history = NAV.filter((n) =>
    ['overview', 'airports', 'airlines', 'routes', 'distributions'].includes(n.id),
  )
  const historicalLink = (id: string) => {
    const q = new URLSearchParams()
    for (const k of ['years', 'reference_year']) if (params.get(k)) q.set(k, params.get(k)!)
    return '/' + id + (q.size ? '?' + q : '')
  }
  const source = metadata?.meta.snapshot_id
  return (
    <>
      <div className="sidebar-heading">
        {collapsed ? 'A' : stream ? 'STREAMING' : 'HISTORICAL'}
        {!collapsed && <small>ANALYTICS</small>}
      </div>
      <nav aria-label="Main navigation">
        {stream
          ? tabs.map(([tab, label, Icon]) => {
              const q = new URLSearchParams(params)
              q.set('tab', tab)
              q.delete('explore')
              const active = (params.get('tab') || 'pulse') === tab
              return (
                <NavLink
                  key={tab}
                  to={'/streaming?' + q}
                  onClick={onNavigate}
                  className={'nav-link ' + (active ? 'selected' : '')}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? label : undefined}
                >
                  <Icon size={19} aria-hidden />
                  {!collapsed && <span>{label}</span>}
                </NavLink>
              )
            })
          : history.map((item) => (
              <NavLink
                key={item.id}
                to={historicalLink(item.id)}
                onClick={onNavigate}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) => 'nav-link ' + (isActive ? 'selected' : '')}
              >
                <item.icon size={19} aria-hidden />
                {!collapsed && (
                  <span>
                    {item.id === 'distributions'
                      ? 'Delays & Disruptions'
                      : item.id === 'status'
                        ? 'Data Health'
                        : item.label}
                  </span>
                )}
              </NavLink>
            ))}
      </nav>
      {!collapsed && <p className="nav-section">TOOLS</p>}
      <nav aria-label="Analysis tools">
        <NavLink
          className="nav-link"
          to={
            stream
              ? '/streaming?' +
                new URLSearchParams({
                  ...Object.fromEntries(params),
                  tab: 'advanced',
                  explore: '1',
                })
              : '/visualizations'
          }
          onClick={onNavigate}
          title="Explore"
        >
          <MagnifyingGlass size={19} aria-hidden />
          {!collapsed && 'Explore'}
        </NavLink>
        {!stream && (
          <NavLink
            className="nav-link"
            to={historicalLink('time')}
            onClick={onNavigate}
            title="Time & Seasonality"
          >
            <Timer size={19} aria-hidden />
            {!collapsed && 'Time & Seasonality'}
          </NavLink>
        )}
        {!stream && (
          <NavLink
            className="nav-link"
            to={historicalLink('directory')}
            onClick={onNavigate}
            title="Directory"
          >
            <Books size={19} aria-hidden />
            {!collapsed && 'Directory'}
          </NavLink>
        )}
        <a
          className="nav-link"
          href="#dataset-table"
          onClick={() => {
            const table = document.getElementById('dataset-table')
            if (table instanceof HTMLDetailsElement) table.open = true
            onNavigate?.()
          }}
          title="Table & CSV Export"
        >
          <DownloadSimple size={19} aria-hidden />
          {!collapsed && 'Table & CSV Export'}
        </a>
      </nav>
      <div className="sidebar-bottom">
        {!collapsed && (
          <>
            <p className="nav-section">DATA SOURCES</p>
            <span className="sidebar-source">
              <span className="tiny-dot" />
              {stream
                ? params.get('source') === 'simulated'
                  ? 'Simulated'
                  : 'AviationStack'
                : 'BTS · Active snapshot'}
            </span>
            <p className="mono">
              {stream
                ? 'Observations by UTC window'
                : source
                  ? source.slice(0, 16)
                  : 'No snapshot available'}
            </p>
            <p className="sidebar-footnote">
              {stream
                ? 'Source polling and UI refresh intervals are shown separately.'
                : '2022–2026 Q1 · 51 source months'}
            </p>
          </>
        )}
      </div>
    </>
  )
}
function UtcClock() {
  const [stamp, setStamp] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setStamp(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <time className="utc-clock" dateTime={stamp.toISOString()} title="UTC time">
      {stamp.toLocaleTimeString('en-GB', { timeZone: 'UTC' })} <small>UTC</small>
    </time>
  )
}
export default function App() {
  const [collapsed, setCollapsed] = useState(true),
    [mobile, setMobile] = useState(false)
  const hidden = useHidden(),
    location = useLocation()
  useEffect(() => {
    document.querySelector('.main-shell')?.scrollTo({ top: 0, left: 0 })
  }, [location.pathname])
  const metadata = useQuery({
    queryKey: ['metadata'],
    queryFn: ({ signal }) => request('metadata', signal),
    staleTime: 60000,
    refetchInterval: hidden ? false : location.pathname === '/streaming' ? 10000 : 60000,
    refetchIntervalInBackground: false,
  })
  return (
    <div className={'app-shell ' + (collapsed ? 'nav-collapsed' : '')}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <Navigation collapsed={collapsed} metadata={metadata.data} />
        <Button
          className="collapse-nav"
          size="icon"
          variant="ghost"
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <ArrowRight /> : <ArrowLeft />}
        </Button>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="mobile-nav">
            <Sheet
              title="AERODATA navigation"
              open={mobile}
              onOpenChange={setMobile}
              trigger={
                <Button size="icon" aria-label="Open menu">
                  <List size={22} />
                </Button>
              }
            >
              <Navigation onNavigate={() => setMobile(false)} metadata={metadata.data} />
            </Sheet>
          </div>
          <a className="command-brand" href="/overview" aria-label="AERODATA home">
            <img className="brand-logo" src="/images/aerodata-logo.svg" alt="" aria-hidden="true" />
            <b>AERODATA</b>
            <span>Operations</span>
          </a>
          <nav className="branch-nav" aria-label="Data branches">
            <NavLink
              className={location.pathname !== '/streaming' ? 'branch-active' : ''}
              to="/overview"
            >
              Historical
            </NavLink>
            <NavLink
              className={location.pathname === '/streaming' ? 'branch-active' : ''}
              to="/streaming"
            >
              Streaming
            </NavLink>
          </nav>
          <div className="topbar-right">
            <span className="source-tag">US AIR TRAFFIC</span>
            <UtcClock />
            <span className="operator-avatar" aria-label="AERODATA workspace">
              AD
            </span>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route
              path="/visualizations"
              element={
                <Suspense fallback={<div className="skeleton chart-skeleton" />}>
                  <VisualizationLab snapshot={metadata.data?.meta.snapshot_id} />
                </Suspense>
              }
            />
            <Route
              path="/:page"
              element={<Workspace metadata={metadata.data} metadataError={metadata.isError} />}
            />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

function useHidden() {
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    const change = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  return hidden
}
function Workspace({ metadata, metadataError }: { metadata?: Envelope; metadataError: boolean }) {
  const queryClient = useQueryClient()
  const { page = 'overview' } = useParams(),
    item = NAV.find((n) => n.id === page)
  const [params, setParams] = useSearchParams(),
    [queryString, setQueryString] = useState(params.toString()),
    hidden = useHidden()
  const streaming = page === 'streaming'
  const explore = params.get('explore') === '1'
  const command =
    !explore &&
    (streaming
      ? ['pulse', 'airports', 'rank', 'network', 'quality'].includes(params.get('tab') || 'pulse')
      : ['overview', 'airlines', 'airports', 'routes', 'distributions', 'status'].includes(page))
  const update = useCallback<Update>(
    (values) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old)
          if (!('page' in values)) next.delete('page')
          for (const [k, v] of Object.entries(values)) {
            if (v === undefined || v === '') next.delete(k)
            else next.set(k, String(v))
          }
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  useEffect(() => {
    const timer = setTimeout(() => setQueryString(params.toString()), params.get('q') ? 250 : 0)
    return () => clearTimeout(timer)
  }, [params])
  const effective = new URLSearchParams(queryString)
  const source = effective.get('source') || 'aviationstack'
  const catalog = (metadata?.data.catalog || []) as Row[]
  const pipelines = catalog.filter((r) => r.source === source).map((r) => String(r.pipeline))
  const pipeline =
    effective.get('pipeline') ||
    (pipelines.includes(metadata?.data.ingestion?.pipeline || '')
      ? metadata!.data.ingestion!.pipeline!
      : pipelines[0] || '')
  if (streaming) {
    effective.set('source', source)
    if (pipeline) effective.set('pipeline', pipeline)
  }
  if (page === 'routes' && !effective.has('years') && metadata?.data.options?.years?.length)
    effective.set('years', metadata.data.options.years.at(-1)!)
  if (page === 'time' && !effective.has('grain')) effective.set('grain', 'daily')
  if (page === 'distributions' && !effective.has('grain')) effective.set('grain', 'month_overall')
  const filters = apiParams(effective, streaming),
    path = streaming ? 'streaming/windows?' + filters : 'historical/' + page + '?' + filters
  const paused = params.get('paused') === '1'
  const query = useQuery({
    queryKey: ['dataset', page, streaming ? null : metadata?.meta.snapshot_id, filters.toString()],
    queryFn: ({ signal }) => request(path, signal),
    enabled: !!item && (!streaming || !!pipeline),
    // A different page has a different row schema. Reusing it can render airline
    // or airport rows as routes while the new request is still loading.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === page &&
      previousQuery.queryKey[2] === (streaming ? null : metadata?.meta.snapshot_id)
        ? previous
        : undefined,
    staleTime: streaming ? 0 : 30000,
    refetchInterval: streaming && !paused && !hidden ? 10000 : false,
    refetchIntervalInBackground: false,
  })
  useEffect(() => {
    if (streaming && query.data && !query.isPlaceholderData) {
      const scopes = query.data.data.options?.scope || []
      const selected = params.get('scope') || 'all'
      if (scopes.length && !scopes.includes(selected))
        update({ scope: scopes[0], carrier: undefined, origin: undefined, dest: undefined })
    }
  }, [streaming, query.data, query.isPlaceholderData, params, update])
  if (!item) return <Navigate to="/overview" replace />
  const available = streaming && !pipeline ? undefined : query.data
  const data = available?.data,
    meta = available?.meta
  const ready = data && meta && !query.isPlaceholderData
  const exportUrl =
    '/api/v1/export/' + (streaming ? 'streaming' : 'historical/' + page) + '?' + filters
  const coverage = metadata?.data.coverage as Row | undefined
  const months = coverage?.months as string[] | undefined
  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">{item.kicker}</p>
          <h1>{item.title}</h1>
          <p className="hero-display">
            {streaming ? 'The latest observations.' : 'The skies at a glance.'}
          </p>
          <p className="page-description">{item.copy}</p>
        </div>
        <div className="page-actions">
          <Button
            size="sm"
            aria-expanded={params.get('filters') === '1'}
            onClick={() => update({ filters: params.get('filters') === '1' ? undefined : '1' })}
          >
            <Funnel />
            Filters
          </Button>
          <Button
            size="sm"
            aria-pressed={explore}
            onClick={() => update({ explore: explore ? undefined : '1' })}
          >
            <MagnifyingGlass />
            {explore ? 'Command Center' : 'Explore'}
          </Button>
          {streaming && (
            <Button
              size="sm"
              aria-pressed={paused}
              onClick={() => update({ paused: paused ? undefined : '1' })}
            >
              {paused ? 'Resume' : 'Pause UI'}
            </Button>
          )}
          <span className="badge">{streaming ? 'API OBSERVATIONS' : 'BTS HISTORICAL'}</span>
          <Button
            aria-label="Refresh data"
            disabled={query.isFetching}
            onClick={() => {
              queryClient.invalidateQueries({ queryKey: ['metadata'] })
              if (!streaming || pipeline) query.refetch()
            }}
          >
            <ArrowsClockwise className={query.isFetching ? 'spin' : ''} />
            Refresh
          </Button>
        </div>
      </section>
      <div className="scope-line" hidden={command}>
        {streaming ? (
          <span>Kafka → Spark Structured Streaming → MongoDB</span>
        ) : (
          <span>
            {months?.length
              ? `${months[0]} → ${months.at(-1)} · ${months.length} historical months`
              : 'Waiting for snapshot metadata'}
          </span>
        )}
        <div className="semantic-legend">
          <span>
            <i style={{ background: '#879dff' }} />
            Traffic
          </span>
          <span>
            <i style={{ background: '#4ed8bb' }} />
            On time
          </span>
          <span>
            <i style={{ background: '#f5bd6b' }} />
            Delayed
          </span>
          <span>
            <i style={{ background: '#f58ba5' }} />
            Cancelled / severely delayed
          </span>
        </div>
      </div>
      <div
        id="workspace-filters"
        className="panel filter-panel"
        hidden={command && params.get('filters') !== '1'}
      >
        <div className="filter-caption">
          <Funnel size={16} />
          FILTERS &amp; VIEW
          <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
            Reset
          </Button>
        </div>
        <Filters page={page} params={effective} update={update} metadata={metadata} data={data} />
        {streaming && (
          <div className="stream-controls">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={params.get('follow') !== '0'}
                onChange={(e) =>
                  update({
                    follow: e.target.checked ? undefined : '0',
                    window: e.target.checked ? undefined : meta?.window_start || undefined,
                  })
                }
              />
              Follow latest window
            </label>
            {params.get('follow') === '0' && (
              <Select
                label="Window details · UTC"
                value={effective.get('window') || ''}
                options={(data?.windows || []).map(
                  (r) => [String(r.start), utc(r.start)] as [string, string],
                )}
                onChange={(v) => update({ window: v })}
              />
            )}
            <Button
              size="sm"
              aria-pressed={paused}
              onClick={() => update({ paused: paused ? undefined : '1' })}
            >
              {paused ? 'Resume refresh' : 'Pause refresh'}
            </Button>
            <span className="muted">
              {paused
                ? 'UI refresh paused'
                : hidden
                  ? 'Tab hidden · polling paused'
                  : 'UI checks the API every 10 seconds'}
            </span>
            <Sheet
              title="Source & Collection Session"
              trigger={
                <Button size="sm">
                  <SlidersHorizontal />
                  Settings
                </Button>
              }
            >
              {data && meta && <IngestionInfo data={data} meta={meta} />}
            </Sheet>
          </div>
        )}
      </div>
      {metadataError && (
        <p className="warning">
          <WarningCircle />
          Unable to load metadata. Check the API and MongoDB; existing data is retained.
        </p>
      )}
      {query.error && (
        <div className="error-banner" role="alert">
          <WarningCircle size={20} />
          <div>
            <strong>Unable to refresh data</strong>
            <p>{query.error.message}</p>
            {query.data && <p>Showing the previous data · {utc(query.data.meta.fetched_at)}.</p>}
          </div>
          <Button onClick={() => query.refetch()}>Retry</Button>
        </div>
      )}
      <div className="source-notices">
        <Sheet
          title="Source Information"
          trigger={
            <Button size="icon" variant="ghost" aria-label="Source Information">
              <Info />
            </Button>
          }
        >
          <dl>
            <dt>Source</dt>
            <dd>{streaming ? source : 'BTS'}</dd>
            <dt>Snapshot</dt>
            <dd>{meta?.snapshot_id || '—'}</dd>
            <dt>Coverage</dt>
            <dd>
              {months?.[0]} → {months?.at(-1)}
            </dd>
          </dl>
          {meta?.warnings
            ?.filter(
              (message) =>
                !(
                  streaming &&
                  !(
                    ['network', 'quality'].includes(params.get('tab') || 'pulse') ||
                    (params.get('tab') === 'advanced' &&
                      (!params.get('stream_advanced') ||
                        params.get('stream_advanced') === 'geography'))
                  ) &&
                  message.startsWith('Missing coordinates')
                ),
            )
            .map((message, i) => (
              <p className="notice" key={i}>
                {message}
              </p>
            ))}
        </Sheet>
      </div>
      {query.isFetching && query.data && (
        <div className="refreshing" role="status">
          Updating data scope…
        </div>
      )}
      {query.isPending && (!streaming || pipeline) ? (
        <div className="loading-state" role="status">
          <div className="kpi-grid command-kpis">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div className="skeleton kpi-skeleton" key={i} />
            ))}
          </div>
          <div className="skeleton chart-skeleton" />
          <span className="sr-only">Loading data</span>
        </div>
      ) : !data ? (
        <Empty>
          {streaming
            ? 'No streaming pipeline is available in MongoDB. Start M3/M4 using the existing guide; opening the dashboard does not call AviationStack.'
            : 'Connect the API or load an M2 snapshot to view data.'}
        </Empty>
      ) : !streaming && !meta?.snapshot_id ? (
        <Empty>No historical snapshot has been published. Streaming is served independently.</Empty>
      ) : (
        <div
          className={query.isPlaceholderData ? 'dataset updating' : 'dataset'}
          aria-busy={!ready}
        >
          {!(data.series || []).length && !['directory', 'status'].includes(page) ? (
            <Empty>
              No statistics match the selected filters or aggregation level. Adjust the scope to
              continue.
            </Empty>
          ) : (
            <>
              {command && meta ? (
                <Suspense fallback={<div className="skeleton chart-skeleton" />}>
                  {streaming ? (
                    <StreamingCommand data={data} meta={meta} params={params} update={update} />
                  ) : (
                    <HistoricalCommand
                      page={page}
                      metadata={metadata}
                      data={data}
                      meta={meta}
                      params={params}
                      update={update}
                    />
                  )}
                </Suspense>
              ) : (
                <>
                  {page === 'overview' && <Overview data={data} />}
                  {page === 'time' && (
                    <TimePage data={data} grain={effective.get('grain') || 'daily'} />
                  )}
                  {(page === 'airlines' || page === 'airports') && (
                    <Ranking
                      data={data}
                      dimension={page === 'airlines' ? 'carrier' : 'origin'}
                      metric={effective.get('metric') || 'flights'}
                      params={params}
                      update={update}
                    />
                  )}
                  {page === 'routes' && <RoutesPage data={data} params={params} update={update} />}
                  {page === 'directory' && (
                    <DirectoryPage data={data} params={params} update={update} />
                  )}
                  {page === 'distributions' && <Distributions data={data} />}
                  {page === 'streaming' && meta && (
                    <StreamingPage data={data} meta={meta} params={params} update={update} />
                  )}
                  {page === 'status' && meta && <StatusPage data={data} meta={meta} />}
                </>
              )}
            </>
          )}
          {meta && (
            <details id="dataset-table" className="glass-data-disclosure">
              <summary>
                <Database size={17} />
                Data
                <DownloadSimple size={15} />
              </summary>
              <DataTable
                rows={data.rows as Row[]}
                meta={meta}
                params={params}
                update={
                  streaming
                    ? (values) => {
                        const filtered = Object.fromEntries(
                          Object.entries(values).filter(([key]) => STREAM_KEYS.includes(key)),
                        )
                        update(filtered)
                      }
                    : update
                }
                exportUrl={exportUrl}
                columns={
                  streaming
                    ? [
                        'window_start_utc',
                        'window_end_utc',
                        'carrier',
                        'origin',
                        'dest',
                        'flights',
                        'dep_n',
                        'on_time',
                        'delayed15',
                        'cancelled',
                        'revision',
                      ]
                    : page === 'distributions'
                      ? [
                          'year',
                          'month',
                          'day',
                          'carrier',
                          'var',
                          'population',
                          'q1',
                          'median',
                          'q3',
                          'n',
                        ]
                      : page === 'directory'
                        ? [
                            'code',
                            'name',
                            'flights',
                            'departures',
                            'arrivals',
                            'otp_operated',
                            'delay15_rate',
                            'cancel_rate',
                            'first_month',
                            'last_month',
                          ]
                        : undefined
                }
              />
            </details>
          )}
        </div>
      )}
    </>
  )
}
function MultiFilter({
  label,
  values,
  selected,
  onChange,
}: {
  label: string
  values: string[]
  selected: string
  onChange: (value: string) => void
}) {
  const chosen = selected.split(',').filter(Boolean)
  return (
    <details className="multi-filter">
      <summary>
        <span>{label}</span>
        <strong>{chosen.length ? chosen.join(', ') : 'All'}</strong>
        <span aria-hidden="true">⌄</span>
      </summary>
      <div className="multi-popover">
        <label>
          <input type="checkbox" checked={!chosen.length} onChange={() => onChange('')} />
          All
        </label>
        {values.map((value) => (
          <label key={value}>
            <input
              type="checkbox"
              checked={chosen.includes(value)}
              onChange={() =>
                onChange(
                  chosen.includes(value)
                    ? chosen.filter((v) => v !== value).join(',')
                    : [...chosen, value].sort().join(','),
                )
              }
            />
            {value}
          </label>
        ))}
      </div>
    </details>
  )
}
function Filters({
  page,
  params,
  update,
  metadata,
  data,
}: {
  page: string
  params: URLSearchParams
  update: Update
  metadata?: Envelope
  data?: Envelope['data']
}) {
  const years = metadata?.data.options?.years || [],
    year = params.get('years') || '',
    grain = params.get('grain') || 'month_overall'
  const capabilities = data?.capabilities?.filters || [],
    source = params.get('source') || 'aviationstack'
  const catalog = (data?.catalog?.length ? data.catalog : metadata?.data.catalog || []) as Row[],
    pipelines = catalog.filter((r) => r.source === source).map((r) => String(r.pipeline))
  if (page === 'status')
    return (
      <p className="muted">
        The M5 loader publishes the snapshot. Processing details and coverage come directly from its
        metadata.
      </p>
    )
  if (page === 'streaming')
    return (
      <div className="filter-grid">
        <Select
          label="Data source"
          value={source}
          options={[
            ['aviationstack', 'AviationStack · Real API'],
            ['simulated', 'Simulated · Test data'],
          ]}
          onChange={(v) =>
            update({
              source: v,
              pipeline: undefined,
              scope: undefined,
              window: undefined,
              carrier: undefined,
              origin: undefined,
              dest: undefined,
            })
          }
        />
        <Select
          label="Pipeline"
          value={params.get('pipeline') || pipelines[0] || ''}
          options={pipelines.length ? pipelines : [['', 'No pipeline available']]}
          onChange={(v) =>
            update({
              pipeline: v,
              scope: undefined,
              window: undefined,
              carrier: undefined,
              origin: undefined,
              dest: undefined,
            })
          }
        />
        <Select
          label="Observation range"
          value={params.get('hours') || '24'}
          options={[
            ['6', '6 hours'],
            ['24', '24 hours'],
            ['168', '7 days'],
            ['0', 'All within read limit'],
          ]}
          onChange={(v) => update({ hours: v, window: undefined })}
        />
        <Select
          label="Aggregation level"
          value={params.get('scope') || 'all'}
          options={(data?.options?.scope?.length ? data.options.scope : Object.keys(SCOPES)).map(
            (s) => [s, SCOPES[s]] as [string, string],
          )}
          onChange={(v) =>
            update({
              scope: v,
              window: undefined,
              carrier: undefined,
              origin: undefined,
              dest: undefined,
            })
          }
        />
        {['carrier', 'origin', 'dest']
          .filter((d) => (params.get('scope') || 'all').split('_').includes(d))
          .map((d) => (
            <Select
              key={d}
              label={
                { carrier: 'Airlines', origin: 'Origin airport', dest: 'Destination airport' }[d]!
              }
              value={params.get(d) || ''}
              options={[['', 'All'], ...(data?.options?.[d] || [])]}
              onChange={(v) => update({ [d]: v, window: undefined })}
            />
          ))}
      </div>
    )
  const allowYears =
    page === 'time'
      ? !params.get('grain') || params.get('grain') === 'daily'
      : page === 'distributions'
        ? grain.includes('year') || !grain.includes('month_of_year')
        : true
  const allowMonths =
    ['overview', 'airlines', 'airports'].includes(page) ||
    (page === 'time' && (!params.get('grain') || params.get('grain') === 'daily'))
  return (
    <div className="filter-grid">
      {page === 'time' && (
        <Select
          label="Time view"
          value={params.get('grain') || 'daily'}
          options={[
            ['daily', 'Daily within range'],
            ['monthly', 'Month of year · all data'],
            ['calendar', 'Calendar day · all data'],
            ['hourly', 'Departure hour · all data'],
          ]}
          onChange={(v) => update({ grain: v, years: undefined, months: undefined })}
        />
      )}
      {page === 'distributions' && (
        <>
          <Select
            label="M2 aggregation level"
            value={grain}
            options={[
              'day_overall',
              'month_overall',
              'month_carrier',
              'month_of_year_overall',
              'month_of_year_carrier',
              'year_overall',
              'year_carrier',
            ]}
            onChange={(v) =>
              update({ grain: v, years: undefined, months: undefined, carrier: undefined })
            }
          />
          <Select
            label="Delay type"
            value={params.get('var') || 'arr'}
            options={[
              ['arr', 'Arrival'],
              ['dep', 'Departure'],
            ]}
            onChange={(v) => update({ var: v })}
          />
          <Select
            label="Population"
            value={params.get('population') || 'all'}
            options={[
              ['all', 'All valid observations'],
              ['late', 'Delay ≥15 min'],
            ]}
            onChange={(v) => update({ population: v })}
          />
        </>
      )}
      {allowYears &&
        (page === 'routes' ? (
          <Select
            label="Year"
            value={year || years.at(-1) || ''}
            options={years}
            onChange={(v) => update({ years: v })}
          />
        ) : (
          <MultiFilter
            label="Year"
            values={years}
            selected={year}
            onChange={(v) => update({ years: v })}
          />
        ))}
      {allowMonths && (
        <MultiFilter
          label="Month"
          values={Array.from({ length: 12 }, (_, i) => String(i + 1))}
          selected={params.get('months') || ''}
          onChange={(v) => update({ months: v })}
        />
      )}
      {page === 'distributions' && grain.includes('month') && (
        <Select
          label="Month"
          value={params.get('months') || ''}
          options={[['', 'All months'], ...Array.from({ length: 12 }, (_, i) => String(i + 1))]}
          onChange={(v) => update({ months: v })}
        />
      )}
      {page === 'directory' && (
        <>
          <Select
            label="Profile type"
            value={params.get('kind') || 'carriers'}
            options={[
              ['carriers', 'Airlines'],
              ['airports', 'Airports'],
            ]}
            onChange={(v) => update({ kind: v, code: undefined, peer: undefined, q: undefined })}
          />
          <Select
            label="Profile"
            value={params.get('code') || String(data?.profile?.code || '')}
            options={data?.options?.code || []}
            onChange={(v) => update({ code: v, peer: undefined })}
          />
        </>
      )}
      {['airlines', 'airports', 'routes'].includes(page) && (
        <Select
          label="Comparison metric"
          value={params.get('metric') || 'flights'}
          options={[
            'flights',
            'delay15_rate',
            'cancel_rate',
            'otp_operated',
            'avg_arr_delay_net',
            'reliability_score',
          ].map(
            (v) =>
              [
                v,
                {
                  flights: 'Traffic',
                  delay15_rate: 'Delay ≥15 min rate',
                  cancel_rate: 'Cancellation rate',
                  otp_operated: 'On-time rate',
                  avg_arr_delay_net: 'Mean arrival delay',
                  reliability_score: 'Reliability score',
                }[v]!,
              ] as [string, string],
          )}
          onChange={(v) => update({ metric: v })}
        />
      )}{' '}
      {['airlines', 'airports', 'routes'].includes(page) && (
        <label className="field">
          Minimum flights
          <input
            type="number"
            min="1"
            max="100000000"
            value={params.get('minimum') || '1'}
            onChange={(e) => update({ minimum: e.target.value || '1' })}
          />
        </label>
      )}
      {page === 'routes' && (
        <Select
          label="Routes on map"
          value={params.get('top') || '150'}
          options={['50', '150', '500', '1000']}
          onChange={(v) => update({ top: v })}
        />
      )}{' '}
      {['carrier', 'origin', 'dest']
        .filter((d) => capabilities.includes(d) && page !== 'overview' && page !== 'time')
        .map((d) => (
          <Select
            key={d}
            label={
              { carrier: 'Airlines', origin: 'Origin airport', dest: 'Destination airport' }[d]!
            }
            value={params.get(d) || ''}
            options={[['', 'All'], ...(data?.options?.[d] || [])]}
            onChange={(v) => update({ [d]: v })}
          />
        ))}
    </div>
  )
}
