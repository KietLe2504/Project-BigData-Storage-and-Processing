import { useEffect, useMemo, useState, useRef, useId } from 'react'
import DeckGL from '@deck.gl/react'
import { ArcLayer, ScatterplotLayer, GeoJsonLayer, TextLayer, ColumnLayer } from '@deck.gl/layers'
import { MapView, WebMercatorViewport, type PickingInfo } from '@deck.gl/core'
import type { FeatureCollection } from 'geojson'
import {
  Minus,
  Plus,
  ArrowCounterClockwise,
  Cube,
  Info,
  ArrowsOut,
  ArrowsIn,
} from '@phosphor-icons/react'
import { Button } from './ui/button'
import { Sheet } from './ui/dialog'
import { fmt, LABELS, type Row } from '../data'
import { hexBins, nodesForEdges, stateColor, type HexCell } from './mapMath'
const WORLD_VIEW = new MapView({ repeat: true })
const INITIAL = { longitude: -98, latitude: 38, zoom: 3, pitch: 0, bearing: 0 }
export default function RouteMap({
  edges: allEdges,
  nodes: allNodes,
  initialMode = 'routes',
  metric = 'delay15_rate',
  onSelect,
  compact = false,
  stateMetrics = [],
  airportPoints,
  caption,
}: {
  initialMode?: 'routes' | 'hex'
  edges: Row[]
  nodes: Row[]
  metric?: string
  onSelect?: (row: Row) => void
  compact?: boolean
  stateMetrics?: Row[]
  airportPoints?: Row[]
  caption?: string
}) {
  const [geo, setGeo] = useState<FeatureCollection | null>(null),
    [view, setView] = useState(INITIAL),
    [threeD, setThreeD] = useState(initialMode === 'hex'),
    [error, setError] = useState(false),
    [statesGeo, setStatesGeo] = useState<FeatureCollection | null>(null),
    [state, setState] = useState(''),
    [paint, setPaint] = useState('states'),
    [mode, setMode] = useState(initialMode),
    [stateError, setStateError] = useState(false)
  const [settings, setSettings] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const changed = () => setExpanded(document.fullscreenElement === panelRef.current)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        setExpanded(false)
        expandButton.current?.focus()
      }
    }
    document.addEventListener('fullscreenchange', changed)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  async function toggleExpanded() {
    if (expanded) {
      if (document.fullscreenElement) await document.exitFullscreen()
      setExpanded(false)
      expandButton.current?.focus()
    } else {
      try {
        await panelRef.current?.requestFullscreen()
        setExpanded(true)
      } catch {
        setExpanded(true)
      }
    }
  }
  const [mapMetric, setMapMetric] = useState(metric)
  const stateRates = useMemo(() => {
    const result: Record<string, { n: number; late: number }> = {}
    for (const row of stateMetrics) {
      const st = String(row.state || '')
      const n = typeof row.arr_n === 'number' ? row.arr_n : row.dep_n
      if (!st || typeof n !== 'number' || typeof row.delayed15 !== 'number') continue
      const group = (result[st] ||= { n: 0, late: 0 })
      group.n += n
      group.late += row.delayed15
    }
    return Object.fromEntries(
      Object.entries(result).map(([st, r]) => [st, r.n > 0 ? r.late / r.n : null]),
    )
  }, [stateMetrics])
  const uid = useId()
  const mapRef = useRef<HTMLDivElement>(null)
  const [mapSize, setMapSize] = useState({ width: 900, height: 440 })
  useEffect(() => {
    if (!mapRef.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setMapSize({ width, height })
    })
    observer.observe(mapRef.current)
    return () => observer.disconnect()
  }, [])
  const edges = useMemo(
    () => allEdges.filter((r) => !state || r.origin_state === state || r.dest_state === state),
    [allEdges, state],
  )
  const nodes = useMemo(
    () =>
      airportPoints
        ? airportPoints.filter((r) => !state || r.state === state)
        : nodesForEdges(allNodes, edges),
    [allNodes, edges, airportPoints, state],
  )
  const cells = useMemo(() => hexBins(nodes), [nodes])
  const stateCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const row of allEdges)
      for (const side of ['origin', 'dest']) {
        const st = String(row[side + '_state'] || '')
        if (st) counts[st] = (counts[st] || 0) + Number(row.flights)
      }
    return counts
  }, [allEdges])
  const stateMax = Math.max(1, ...Object.values(stateCounts))
  const cellMax = Math.max(1, ...cells.map((c) => c.movements))
  useEffect(() => {
    const controller = new AbortController()
    fetch('/world.geojson', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(setGeo)
      .catch(() => {})
    fetch('/us-states.geojson', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('states')
        return r.json()
      })
      .then(setStatesGeo)
      .catch(() => {
        if (!controller.signal.aborted) setStateError(true)
      })
    return () => controller.abort()
  }, [])
  const signature =
    nodes
      .map((r) => r.code)
      .sort()
      .join(',') + `:${mapSize.width}:${mapSize.height}`
  const fitted = useRef('')
  function fit(all = false) {
    if (!nodes.length) return { ...INITIAL, pitch: threeD ? 38 : 0 }
    // Start with a legible mainland view; every airport remains in the layers.
    // The full extent is available explicitly for Alaska, Hawaii and territories.
    const mainland = nodes.filter(
      (r) =>
        Number(r.lon) >= -126 && Number(r.lon) <= -66 && Number(r.lat) >= 24 && Number(r.lat) <= 50,
    )
    const focus = !all && !state && mainland.length > 1 ? mainland : nodes
    const lons = focus.map((r) => (Number(r.lon) + 360) % 360).sort((a, b) => a - b)
    let gap = -1,
      start = lons[0]
    lons.forEach((v, i) => {
      const next = lons[(i + 1) % lons.length] + (i === lons.length - 1 ? 360 : 0)
      if (next - v > gap) {
        gap = next - v
        start = next % 360
      }
    })
    const center = ((start + (360 - gap) / 2 + 180) % 360) - 180
    const points = focus.map((r) => [
      center + ((Number(r.lon) - center + 540) % 360) - 180,
      Math.max(-80, Math.min(80, Number(r.lat))),
    ])
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    try {
      const v = new WebMercatorViewport(mapSize).fitBounds(
        [
          [Math.min(...xs) - 0.3, Math.min(...ys) - 0.3],
          [Math.max(...xs) + 0.3, Math.max(...ys) + 0.3],
        ],
        { padding: 45, maxZoom: 7 },
      )
      return {
        ...INITIAL,
        longitude: v.longitude,
        latitude: v.latitude,
        zoom: v.zoom,
        pitch: threeD ? 38 : 0,
      }
    } catch {
      return INITIAL
    }
  }
  useEffect(() => {
    if (signature && signature !== fitted.current) {
      fitted.current = signature
      setView(fit())
    }
  }, [signature])
  function color(row: Row): [number, number, number] {
    let value = Number(row[mapMetric])
    if (row[mapMetric] == null || !Number.isFinite(value)) return [148, 163, 184]
    if (mapMetric === 'flights') {
      const t = Math.sqrt(value / max)
      return [Math.round(100 + 35 * t), Math.round(140 + 45 * t), 255]
    }
    const ceiling =
      mapMetric === 'cancel_rate'
        ? 0.1
        : mapMetric === 'avg_arr_delay_net'
          ? 30
          : mapMetric === 'reliability_score'
            ? 100
            : mapMetric === 'otp_operated'
              ? 1
              : 0.5
    value = Math.max(0, Math.min(1, value / ceiling))
    if (mapMetric === 'otp_operated' || mapMetric === 'reliability_score') value = 1 - value
    return [
      Math.round(78 + 167 * value),
      Math.round(216 - 77 * value),
      Math.round(187 - 22 * value),
    ]
  }
  const max = Math.max(1, ...(airportPoints || edges).map((e) => Number(e.flights) || 0))
  const layers = useMemo(
    () => [
      ...(geo
        ? [
            new GeoJsonLayer({
              id: 'land',
              data: geo,
              filled: true,
              stroked: true,
              getFillColor: [29, 43, 48, 180],
              getLineColor: [64, 83, 115],
              lineWidthMinPixels: 1,
            }),
          ]
        : []),
      ...(statesGeo
        ? [
            new GeoJsonLayer({
              id: 'us-states',
              data: statesGeo,
              pickable: true,
              filled: true,
              stroked: true,
              getFillColor: (f) => {
                const st = String(f.properties?.postal),
                  value = stateCounts[st]
                if (paint === 'none') return [15, 25, 43, 80]
                if (paint === 'delay') {
                  const rate = stateRates[st]
                  if (rate == null) return [65, 81, 101, 160]
                  const t = Math.min(1, rate / 0.5)
                  return [
                    Math.round(52 + 199 * t),
                    Math.round(211 - 98 * t),
                    Math.round(153 - 20 * t),
                    180,
                  ]
                }
                if (paint === 'states')
                  return stateColor(st, state && state !== st ? 50 : compact ? 95 : 175)
                if (value == null) return [35, 47, 66, 160]
                const t = Math.sqrt(value / stateMax)
                return [
                  Math.round(32 + 46 * t),
                  Math.round(65 + 151 * t),
                  Math.round(104 + 83 * t),
                  200,
                ]
              },
              getLineColor: [170, 190, 220, 180],
              lineWidthMinPixels: 1,
              onClick: (info) => {
                if (info.object) setState(String(info.object.properties?.postal))
              },
              updateTriggers: { getFillColor: [paint, state, stateCounts, stateMax, stateRates] },
            }),
          ]
        : []),
      new ColumnLayer<HexCell>({
        id: 'activity-hexagons',
        data: mode === 'hex' ? cells : [],
        pickable: true,
        diskResolution: 6,
        // 512 common units span the world, matching the bin grid in projected metres.
        radiusUnits: 'common',
        radius: (85000 / (2 * Math.PI * 6378137)) * 512,
        angle: 30,
        extruded: true,
        getPosition: (c) => [c.lon, c.lat],
        getElevation: (c) => Math.sqrt(c.movements / cellMax) * 300000,
        getFillColor: (c) => [Math.round(80 + (55 * c.movements) / cellMax), 180, 225, 200],
        stroked: true,
        getLineColor: [150, 220, 255],
        lineWidthMinPixels: 1,
      }),
      new ArcLayer<Row>({
        id: 'routes',
        data: mode === 'routes' && !airportPoints ? edges : [],
        pickable: true,
        getSourcePosition: (r) => [Number(r.origin_lon), Number(r.origin_lat)],
        getTargetPosition: (r) => [Number(r.dest_lon), Number(r.dest_lat)],
        getSourceColor: color,
        getTargetColor: color,
        updateTriggers: { getSourceColor: [mapMetric], getTargetColor: [mapMetric] },
        getWidth: (r) => 1 + 5 * Math.sqrt(Number(r.flights) / max),
        getHeight: threeD ? 0.25 : 0,
        opacity: 0.65,
        onClick: (info: PickingInfo<Row>) => {
          if (info.object) onSelect?.(info.object)
        },
      }),
      new ScatterplotLayer<Row>({
        id: 'airports',
        data: mode === 'routes' ? nodes : [],
        pickable: true,
        getPosition: (r) => [Number(r.lon), Number(r.lat)],
        getRadius: (r) =>
          3 +
          9 *
            Math.sqrt(
              Number(r.flights ?? r.movements) /
                Math.max(1, ...nodes.map((n) => Number(n.flights ?? n.movements))),
            ),
        radiusUnits: 'pixels',
        getFillColor: airportPoints ? color : [56, 189, 248],
        updateTriggers: { getFillColor: [mapMetric, airportPoints] },
        stroked: true,
        getLineColor: [220, 230, 255],
        lineWidthMinPixels: 1,
        onClick: (info: PickingInfo<Row>) => {
          if (info.object) onSelect?.(info.object)
        },
      }),
      ...(statesGeo
        ? [
            new TextLayer({
              id: 'state-labels',
              data: statesGeo.features,
              pickable: false,
              visible: view.zoom >= 3,
              getPosition: (f) => [Number(f.properties?.longitude), Number(f.properties?.latitude)],
              getText: (f) => String(f.properties?.postal),
              getSize: 13,
              getColor: [255, 255, 255, 255],
              getTextAnchor: 'middle',
              getAlignmentBaseline: 'center',
              fontFamily: 'Aero Inter, Inter, sans-serif',
              fontWeight: 600,
              fontSettings: { sdf: true },
              outlineWidth: 0,
              // Keep screen-facing labels above polygons and routes, including in 3D.
              parameters: { depthCompare: 'always', depthWriteEnabled: false },
            }),
          ]
        : []),
    ],
    [
      geo,
      edges,
      nodes,
      metric,
      mapMetric,
      airportPoints,
      stateRates,
      max,
      threeD,
      onSelect,
      statesGeo,
      stateCounts,
      stateMax,
      paint,
      state,
      mode,
      cells,
      cellMax,
      view.zoom,
    ],
  )
  return (
    <section
      ref={panelRef}
      className={
        'panel map-panel ' + (compact ? 'command-map ' : '') + (expanded ? 'map-expanded' : '')
      }
    >
      <div className="panel-head">
        <div>
          <p className="eyebrow">NETWORK EXPLORER</p>
          <h2>Air Network</h2>
        </div>
        <div className="chart-actions">
          <Button
            ref={expandButton}
            size="icon"
            aria-label={expanded ? 'Exit fullscreen map' : 'Fullscreen map'}
            aria-pressed={expanded}
            onClick={toggleExpanded}
          >
            {expanded ? <ArrowsIn /> : <ArrowsOut />}
          </Button>
          <Sheet
            title="Map Information"
            container={expanded ? panelRef.current : undefined}
            trigger={
              <Button size="icon" variant="ghost" aria-label="Map Information">
                <Info />
              </Button>
            }
          >
            <p>{caption || 'Airports and routes within the current filters.'}</p>
            <p>
              Color by {LABELS[mapMetric] || mapMetric}; gray = missing value. Connections between
              airports, not aircraft GPS positions. State filters change the map only.
            </p>
            <p>
              Reset focuses the contiguous United States. Choose “Full network” to include Alaska,
              Hawaii and territories. All airports remain in the data.
            </p>
            <p>Boundaries: Natural Earth · 50 states + DC · Public domain.</p>
            <div className="map-legend" data-testid="state-legend">
              {paint === 'delay' ? (
                <span>
                  States: delay ≥15 min · total delayed15 / total valid sample · gray = missing
                  sample
                </span>
              ) : paint === 'volume' ? (
                <>
                  <span className="volume-ramp" />0 → {fmt(stateMax)} endpoint movements · gray:
                  outside the route subset
                </>
              ) : (
                <span>
                  {paint === 'none'
                    ? 'Neutral background · state boundaries'
                    : 'Each color identifies a state · zoom in for postal abbreviations'}
                </span>
              )}
              <span>
                {edges.length} routes · {nodes.length} airports ·{' '}
                {mode === 'hex' ? cells.length + ' hexagons' : 'route width reflects traffic'}
              </span>
            </div>
            <details className="map-state-data chart-data">
              <summary>State Traffic Table</summary>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>State</th>
                      <th>Endpoint movements</th>
                      <th>Select</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(stateCounts)
                      .sort((a, b) => b[1] - a[1])
                      .map(([st, value]) => (
                        <tr key={st}>
                          <td>{st}</td>
                          <td>{fmt(value)}</td>
                          <td>
                            <button className="text-button" onClick={() => setState(st)}>
                              View {st}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </details>
          </Sheet>
          <Button
            size="icon"
            aria-label="Zoom in map"
            onClick={() => setView((v) => ({ ...v, zoom: Math.min(10, v.zoom + 1) }))}
          >
            <Plus />
          </Button>
          <Button
            size="icon"
            aria-label="Zoom out map"
            onClick={() => setView((v) => ({ ...v, zoom: Math.max(1, v.zoom - 1) }))}
          >
            <Minus />
          </Button>
          <Button size="icon" aria-label="Reset map" onClick={() => setView(fit())}>
            <ArrowCounterClockwise />
          </Button>
          <Button size="sm" onClick={() => setView(fit(true))}>
            Full network
          </Button>
          <Button
            size="sm"
            aria-pressed={threeD}
            onClick={() => {
              setThreeD(!threeD)
              setView((v) => ({ ...v, pitch: threeD ? 0 : 38 }))
            }}
          >
            <Cube />
            2D / 3D
          </Button>
          {compact && (
            <Button size="sm" aria-expanded={settings} onClick={() => setSettings(!settings)}>
              Map layers
            </Button>
          )}
        </div>
      </div>
      {compact && (
        <div className="map-metric-tabs" role="group" aria-label="Route color metric">
          {[
            ['flights', 'Traffic'],
            ['delay15_rate', 'Delay ≥15 min'],
            ['severe60_rate', 'Delay ≥60 min'],
          ].map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              aria-pressed={mapMetric === key}
              onClick={() => setMapMetric(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className="map-toolbar" hidden={compact && !settings}>
        <div className="field">
          <label htmlFor={uid + 'paint'}>Map background</label>
          <select id={uid + 'paint'} value={paint} onChange={(e) => setPaint(e.target.value)}>
            <option value="states">Distinct state colors</option>
            <option value="volume">Traffic by state</option>
            {stateMetrics.length > 0 && <option value="delay">Delay ≥15 min rate by state</option>}
            <option value="none">Neutral</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={uid + 'state'}>State filter</label>
          <select id={uid + 'state'} value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">All states</option>
            {[...(statesGeo?.features || [])]
              .sort((a, b) => String(a.properties?.name).localeCompare(String(b.properties?.name)))
              .map((f) => (
                <option key={String(f.properties?.postal)} value={String(f.properties?.postal)}>
                  {String(f.properties?.name)} · {String(f.properties?.postal)}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={uid + 'mode'}>Geographic layer</label>
          <select
            id={uid + 'mode'}
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as 'routes' | 'hex')
              setThreeD(e.target.value === 'hex')
              setView((v) => ({ ...v, pitch: e.target.value === 'hex' ? 45 : 0 }))
            }}
          >
            <option value="routes">Route network</option>
            <option value="hex">3D Hexagons · endpoint density</option>
          </select>
        </div>
        <Button size="sm" onClick={() => setView({ ...INITIAL, pitch: mode === 'hex' ? 45 : 0 })}>
          United States
        </Button>
      </div>
      {stateError && (
        <p className="warning">
          Unable to load state boundaries. The route network and data table remain available.
        </p>
      )}
      <div
        ref={mapRef}
        className="map-canvas"
        data-testid="route-map"
        tabIndex={0}
        role="region"
        aria-label="US state and route map; use arrow keys to pan"
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            setView((v) => ({
              ...v,
              longitude:
                v.longitude + (e.key === 'ArrowLeft' ? -2 : e.key === 'ArrowRight' ? 2 : 0),
              latitude: Math.max(
                -80,
                Math.min(
                  80,
                  v.latitude + (e.key === 'ArrowUp' ? 2 : e.key === 'ArrowDown' ? -2 : 0),
                ),
              ),
            }))
          }
        }}
      >
        {!error ? (
          <DeckGL
            views={WORLD_VIEW}
            viewState={view}
            onViewStateChange={({ viewState }) => setView(viewState as typeof view)}
            controller
            layers={layers}
            onError={() => setError(true)}
            getTooltip={({ object }) =>
              object
                ? {
                    text: object.properties?.postal
                      ? `${object.properties.name} (${object.properties.postal})\n${paint === 'delay' ? 'Delay ≥15 min: ' + fmt(stateRates[object.properties.postal], 'delay15_rate') : fmt(stateCounts[object.properties.postal]) + ' endpoint movements in the route subset'}`
                      : object.airports
                        ? `${fmt(object.movements)} endpoint movements Airport: ${object.airports.join(', ')}`
                        : object.code
                          ? `${object.code} · ${object.name}\n${airportPoints ? fmt(object.flights) + ' flights · delay ≥15 min: ' + fmt(object.delay15_rate, 'delay15_rate') : fmt(object.movements) + ' endpoint movements'}`
                          : `${object.origin} → ${object.dest}\n${fmt(object.flights)} flights Delay ≥15 min: ${fmt(object.delay15_rate, 'delay15_rate')}`,
                    style: { background: '#18243b', color: '#edf2ff', fontSize: '13px' },
                  }
                : null
            }
          />
        ) : (
          <div className="empty">
            WebGL unavailable. Use the route table and airport selectors below.
          </div>
        )}
        <div className="map-attribution">Natural Earth · 50 states + DC · Public domain</div>
      </div>
    </section>
  )
}
