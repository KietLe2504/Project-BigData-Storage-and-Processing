import { useState } from 'react'
import { Chart, axis, bars, line, type Option } from './Chart'
import * as cc from './commandCharts'
import * as advanced from './AdvancedCharts'
import { Unavailable } from './StreamingAdvanced'
import { num, utc, COLORS, type Row } from '../data'

const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : [])
function Plot({ rows, ...props }: Parameters<typeof Chart>[0]) {
  return rows?.length ? (
    <Chart rows={rows} {...props} />
  ) : (
    <Unavailable
      title={props.title}
      text="No matching source data in this scope. Run the advanced profiling step if this chart needs flight-level data."
    />
  )
}
export function lollipop(rows: Row[], dimension: string, metric: string): Option {
  const rate = /rate|otp/.test(metric)
  const value = (r: Row) => (num(r[metric]) === null ? null : Number(r[metric]) * (rate ? 100 : 1))
  return {
    legend: { show: false },
    grid: { left: 130, right: 40, top: 30, bottom: 55 },
    tooltip: { trigger: 'item' },
    xAxis: axis(
      metric.includes('pp')
        ? 'Percentage points'
        : rate
          ? '%'
          : metric === 'flights'
            ? 'Flights'
            : 'Minutes',
    ),
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((r) => r[dimension]),
      axisLabel: { interval: 0 },
    },
    series: [
      {
        type: 'bar',
        barWidth: 2,
        data: rows.map(value),
        itemStyle: { color: '#7895a7' },
      },
      {
        type: 'scatter',
        symbolSize: 10,
        data: rows.map((r) => ({
          value: value(r),
          itemStyle: { color: Number(r[metric]) > 0 ? COLORS[3] : COLORS[1] },
        })),
      },
    ],
  }
}
export function DelaySegments({ totals, stream = false }: { totals: Row; stream?: boolean }) {
  const n = num(totals[stream ? 'dep_n' : 'arr_n'])
  const on = num(totals.on_time),
    late = num(totals.delayed15),
    severe = num(totals.delayed60)
  const valid =
    n !== null &&
    n > 0 &&
    on !== null &&
    late !== null &&
    severe !== null &&
    on + late === n &&
    severe <= late
  const mix = valid ? [(on / n) * 100, ((late - severe) / n) * 100, (severe / n) * 100] : []
  return (
    <Plot
      title={stream ? 'Departure Delay Mix' : 'Arrival Delay Mix'}
      kicker={stream ? 'S02 · 100% SEGMENTED' : 'H33 · 100% SEGMENTED'}
      rows={valid ? [totals] : []}
      height={180}
      note="Three mutually exclusive groups within valid delay samples. Cancellations and diversions are separate."
      option={{
        tooltip: { trigger: 'item', formatter: '{a}: {c}%' },
        xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
        yAxis: { type: 'category', data: ['Valid delay samples'] },
        series: ['<15 min', '15–59 min', '≥60 min'].map((name, i) => ({
          type: 'bar',
          name,
          stack: 'mix',
          data: [mix[i]],
          itemStyle: { color: [COLORS[1], COLORS[2], COLORS[3]][i] },
          label: {
            show: true,
            formatter: (p: { value: number }) => (p.value >= 4 ? p.value.toFixed(1) + '%' : ''),
            color: '#07131d',
          },
        })),
      }}
    />
  )
}
export function CoverageBullet({ totals, stream = true }: { totals: Row; stream?: boolean }) {
  const rows = [
    {
      metric: 'Delay coverage',
      rate: stream
        ? num(totals.delay_coverage_rate)
        : Number(totals.flights) > 0 && num(totals.arr_n) !== null
          ? Number(totals.arr_n) / Number(totals.flights)
          : null,
    },
    {
      metric: stream ? 'Departure OTP' : 'Arrival OTP',
      rate: num(totals[stream ? 'otp_departure' : 'otp_operated']),
    },
  ].filter((r) => r.rate !== null)
  return (
    <Plot
      title={stream ? 'Delay Coverage & Departure OTP' : 'Arrival Delay Coverage & OTP'}
      kicker={stream ? 'S07 · BULLET PROFILE' : 'H33 · VALID ARRIVAL SAMPLES'}
      rows={rows}
      height={190}
      note={
        stream
          ? 'Coverage = dep_n / flights; OTP = on_time / dep_n. Track = 100%; no invented target.'
          : 'Coverage = arr_n / flights; operated OTP = on_time / arr_n. Unknown delay is not counted as on time.'
      }
      option={{
        ...bars(rows, 'metric', 'rate', true),
        xAxis: {
          ...axis('%'),
          max: 1,
          axisLabel: { formatter: (v: number) => `${Math.round(v * 100)}%` },
        },
        series: [
          {
            type: 'bar',
            showBackground: true,
            backgroundStyle: { color: '#ffffff12' },
            barWidth: 14,
            data: rows.map((r) => r.rate),
            label: {
              show: true,
              position: 'right',
              formatter: (p: { value: number }) => `${(p.value * 100).toFixed(1)}%`,
            },
          },
        ],
      }}
    />
  )
}
export function HistoricalExtras({
  page,
  profile,
  carriers,
  totals,
  monthly = [],
}: {
  page: string
  profile: Row
  carriers: Row[]
  totals: Row
  monthly?: Row[]
}) {
  if (!['overview', 'airports', 'routes', 'distributions'].includes(page)) return null
  const concentration = arr(profile.airport_concentration).slice(0, 20)
  const rankings = arr(profile.network_metrics).slice(0, 30)
  const deviations = arr(profile.route_deviation).slice(0, 20)
  const anomalies = arr(profile.anomalies).slice(0, 20)
  const hierarchy = arr(profile.hierarchy)
  const shares: Row[] = concentration.flatMap((a) =>
    hierarchy
      .filter((r) => r.origin === a.origin)
      .map((r) => ({ ...r, share: (Number(r.flights) / Number(a.flights)) * 100 })),
  )
  const names = [...new Set(shares.map((r) => String(r.carrier)))]
  const causeKeys = ['carrier', 'weather', 'nas', 'security', 'late_aircraft']
  const airportMinutes: Row[] = concentration
    .slice(0, 10)
    .flatMap((a) => {
      const months = arr(profile.airport_monthly).filter((r) => r.origin === a.origin)
      return causeKeys.flatMap((cause) =>
        months.length && months.every((r) => num(r['cause_' + cause]) !== null)
          ? [
              {
                source: cause.replace('_', ' '),
                target: String(a.origin),
                value: months.reduce((sum, r) => sum + Number(r['cause_' + cause]), 0),
              },
            ]
          : [],
      )
    })
    .filter((r) => Number(r.value) > 0)
  const causeNodes = [
    ...new Set(airportMinutes.flatMap((r) => [String(r.source), String(r.target)])),
  ]
  const causes = ['cancel_a', 'cancel_b', 'cancel_c', 'cancel_d'].map((key, i) => ({
    cause: ['Airline', 'Weather', 'NAS', 'Security'][i],
    flights:
      carriers.length && carriers.every((r) => num(r[key]) !== null)
        ? carriers.reduce((sum, r) => sum + Number(r[key]), 0)
        : null,
  }))
  const graph = advanced.network(
    arr(profile.route_deviation).map((r) => ({ ...r, flights: r.flights })),
  )
  const graphSeries = (graph.series as Record<string, unknown>[])[0]
  const graphNodes = graphSeries.data as { name: string; [key: string]: unknown }[]
  graphSeries.data = graphNodes.map((node) => {
    const r = rankings.find((r) => r.code === node.name)
    return {
      ...node,
      value: r?.pagerank,
      symbolSize: 14 + 60 * Math.sqrt(Number(r?.pagerank || 0)),
      tooltip: {
        formatter: `${node.name}\nPageRank: ${Number(r?.pagerank || 0).toFixed(5)}\nDegree: ${r?.degree ?? '—'}`,
      },
    }
  })
  if (page === 'overview')
    return (
      <details className="command-explore">
        <summary>Monthly Performance & Unusual Days</summary>
        <div className="chart-grid">
          <Plot
            title="Monthly Operating Performance"
            kicker="H02 · PERFORMANCE RATES"
            rows={monthly}
            option={line(
              monthly.map((r) => ({
                ...r,
                period: r.period || `${r.year}-${String(r.month).padStart(2, '0')}`,
              })),
              'period',
              [
                ['otp_scheduled', 'Scheduled OTP'],
                ['cancel_rate', 'Cancelled'],
                ['delay15_rate', 'Delay ≥15 min'],
              ],
              true,
            )}
            height={380}
            note="Monthly rates use their own denominators; dates retain the KPI filters and published coverage."
          />
          <Plot
            title="Unusual Days & Holidays"
            kicker="H08 · WEEKDAY BASELINE"
            rows={anomalies.map((r) => ({
              ...r,
              label: `${r.period}${r.holiday ? ' · ' + r.holiday : ''}`,
            }))}
            option={lollipop(
              anomalies.map((r) => ({
                ...r,
                label: `${r.period}${r.holiday ? ' · ' + r.holiday : ''}`,
              })),
              'label',
              'delta_pp',
            )}
            height={660}
            note="Top days by absolute within-weekday z-score of cancellation rate. Delta is percentage points from the same year's weekday mean. Holiday labels use actual federal holiday dates, not observed closures; association is not a causal holiday effect."
          />
        </div>
      </details>
    )
  if (page === 'airports')
    return (
      <details className="command-explore">
        <summary>Airline Concentration & Airport Directory</summary>
        <div className="chart-grid">
          <Plot
            title="Airline Concentration by Airport"
            kicker="H22 · HHI 0–10,000"
            rows={concentration}
            option={bars(concentration, 'origin', 'hhi', true)}
            height={600}
            note="HHI = sum of squared carrier flight shares × 10,000 within each departure airport and selected reference year. Higher values indicate more concentration, not worse performance."
          />
          <Plot
            title="Airline Share within Airports"
            kicker="H22 · 100% STACKED"
            rows={shares}
            height={600}
            note="Full carrier shares for the selected airports; denominator is flights at each airport."
            option={{
              legend: { type: 'scroll', bottom: 0 },
              xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
              yAxis: {
                type: 'category',
                data: concentration.map((r) => r.origin),
                axisLabel: { interval: 0 },
              },
              series: names.map((name, i) => ({
                type: 'bar',
                name,
                stack: 'share',
                itemStyle: { color: COLORS[i % COLORS.length] },
                data: concentration.map(
                  (a) =>
                    shares.find((r) => r.origin === a.origin && r.carrier === name)?.share || 0,
                ),
              })),
            }}
          />
        </div>
        <Plot
          title="Delay Causes by Departure Airport"
          kicker="H34 · REPORTED MINUTES"
          rows={airportMinutes}
          height={460}
          option={{
            legend: { show: false },
            tooltip: { trigger: 'item' },
            series: [
              {
                type: 'sankey',
                data: causeNodes.map((name) => ({ name })),
                links: airportMinutes,
                nodeGap: 18,
                left: 100,
                right: 60,
                label: { color: '#e2e8f0' },
                lineStyle: { color: 'gradient', opacity: 0.4 },
              },
            ],
          }}
          note="Five BTS cause groups → top 10 selected origin airports by flights. Weights are reported delay-cause minutes from the same reference year, not counts of affected flights."
        />
        <AirportCatalog rows={arr(profile.airport_catalog)} />
      </details>
    )
  if (page === 'routes')
    return (
      <details className="command-explore">
        <summary>Network Centrality & Route Delay Baselines</summary>
        <div className="chart-grid">
          <Plot
            title="Airport Centrality Network"
            kicker="H28 · WEIGHTED PAGERANK"
            rows={rankings}
            option={graph}
            height={540}
            note="Directed weighted PageRank, damping 0.85, including dangling nodes; calculated over all routes read for the reference year. Visible graph is a major-airport subnetwork; node size uses PageRank. Degree counts distinct adjacent airports."
          />
          <Plot
            title="Route Delay vs Origin Baseline"
            kicker="H29 · MINUTE DIFFERENCE"
            rows={deviations}
            option={lollipop(deviations, 'route', 'delta')}
            height={730}
            note="Route mean net arrival delay minus the origin's weighted mean net arrival delay, using valid arr_n denominators in the same reference year; top 20 routes by traffic."
          />
        </div>
      </details>
    )
  if (page === 'distributions')
    return (
      <details className="command-explore">
        <summary>Sample Coverage & Cancellation Causes</summary>
        <div className="chart-grid">
          <DelaySegments totals={totals} />
          <CoverageBullet totals={totals} stream={false} />
          <Plot
            title="Cancellation Causes"
            kicker="H35 · REPORTED BTS CODES"
            rows={causes.filter((r) => r.flights !== null)}
            option={cc.tree(
              causes.filter((r) => r.flights !== null),
              'cause',
            )}
            height={340}
            note="A Airline, B Weather, C NAS, D Security; reported cancellation counts only, not delay-cause minutes."
          />
        </div>
      </details>
    )
  return null
}

function AirportCatalog({ rows }: { rows: Row[] }) {
  const [search, setSearch] = useState('')
  const filtered = rows.filter((r) =>
    [r.code, r.name, r.city, r.state, r.icao]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase()),
  )
  return (
    <section className="panel airport-catalog">
      <h2>Airport Geography & Identifiers</h2>
      <input
        type="search"
        aria-label="Search airport geography"
        placeholder="Search state, city or airport…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {['IATA', 'Airport', 'City', 'State', 'ICAO'].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={String(r.code)}>
                {['code', 'name', 'city', 'state', 'icao'].map((k) => (
                  <td key={k}>{String(r[k] || '—')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function FlightAnalytics({ profile }: { profile: Row }) {
  const source = (profile.flight_analytics || {}) as Row
  const week = arr(source.weekday_hour),
    cells = arr(source.distance_delay),
    tails = arr(source.tails),
    transitions = arr(source.transitions),
    flights = arr(source.flights)
  const [search, setSearch] = useState(''),
    [flight, setFlight] = useState<Row | null>(null)
  const sample = flights.filter((r) =>
    [r.flight_number, r.carrier, r.origin, r.dest, r.tail, r.date]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase()),
  )
  const timeline = flight ? [flight] : sample.slice(0, 8)
  const clocks: [string, string][] = [
    ['scheduled_departure_utc', 'Scheduled departure'],
    ['departure_utc', 'Actual departure'],
    ['scheduled_arrival_utc', 'Scheduled arrival'],
    ['arrival_utc', 'Actual arrival'],
  ]
  const label = (r: Row) => `${r.carrier} ${r.flight_number} · ${r.origin}–${r.dest}`
  const events: [string, string][] = [
    ['dep_delay', 'Departure offset'],
    ['arr_delay', 'Arrival offset'],
  ]
  const timelineOption: Option = {
    tooltip: { trigger: 'item' },
    grid: { left: 190, right: 35, top: 35, bottom: 65 },
    xAxis: axis('Offset from schedule · min'),
    yAxis: { type: 'category', data: timeline.map(label), axisLabel: { interval: 0 } },
    series: [
      {
        type: 'scatter',
        name: 'Scheduled',
        symbol: 'diamond',
        symbolSize: 11,
        itemStyle: { color: '#e2e8f0' },
        data: timeline.map((r) => [0, label(r)]),
      },
      ...events.map(([key, name], i) => ({
        type: 'scatter',
        name,
        symbolSize: 11,
        itemStyle: { color: COLORS[i] },
        data: timeline.filter((r) => num(r[key]) !== null).map((r) => [r[key], label(r)]),
      })),
      ...timeline.flatMap((r) =>
        events
          .filter(([key]) => num(r[key]) !== null)
          .map(([key], i) => ({
            type: 'line',
            symbol: 'none',
            silent: true,
            lineStyle: { color: COLORS[i], opacity: 0.6, width: 2 },
            data: [
              [0, label(r)],
              [r[key], label(r)],
            ],
          })),
      ),
    ],
  }
  return (
    <>
      <div className="chart-grid flight-analytics-grid">
        <Plot
          title="Weekday × Departure Hour"
          kicker="H37 · LOCAL SCHEDULED HOUR"
          rows={week}
          option={cc.heat(week, 'dep_hour', 'dow', 'delay15_rate')}
          height={430}
          note="Joint weekday/hour aggregate from actual flight records. Day 1 = Monday. Delay rate uses valid arrival samples; missing cells are blank."
        />
        <Plot
          title="Distance × Arrival Delay"
          kicker="H38 · BINNED SCATTER"
          rows={cells}
          height={500}
          note="100-mile × 5-minute cells from operated flights; size is sample count. At most 5,000 most populated cells per year; not raw points or a causal model."
          option={{
            legend: { show: false },
            xAxis: axis('Distance · miles'),
            yAxis: axis('Arrival delay · min'),
            dataZoom: [
              { type: 'inside', yAxisIndex: 0, startValue: -60, endValue: 240, filterMode: 'none' },
              {
                type: 'slider',
                yAxisIndex: 0,
                startValue: -60,
                endValue: 240,
                filterMode: 'none',
                width: 10,
                left: 0,
              },
            ],
            series: [
              {
                type: 'scatter',
                data: cells.map((r) => [
                  Number(r.distance_bin) + 50,
                  Number(r.delay_bin) + 2.5,
                  r.count,
                ]),
                symbolSize: (v: number[]) =>
                  4 +
                  24 * Math.sqrt(Number(v[2]) / Math.max(1, ...cells.map((r) => Number(r.count)))),
                itemStyle: { opacity: 0.5, color: COLORS[0] },
              },
            ],
          }}
        />
        <Plot
          title="Scheduled vs Actual Flight Times"
          kicker="H39 · PUBLISHED SCHEDULE OFFSETS"
          rows={timeline}
          option={timelineOption}
          height={450}
          note="Zero is the scheduled time for each event at its own airport. Departure/arrival offsets use the published BTS net delays; these are not elapsed flight times. Absolute arrival dates are not reconstructed when elapsed-time fields are absent."
        />
        <Plot
          title="Aircraft Activity by Tail Number"
          kicker="H40 · TOP 50 IN REFERENCE YEAR"
          rows={tails.map((r) => ({ ...r, label: `${r.carrier} · ${r.tail}` }))}
          option={lollipop(
            tails.map((r) => ({ ...r, label: `${r.carrier} · ${r.tail}` })),
            'label',
            'flights',
          )}
          height={600}
          note="Count of published clean flights by carrier/tail, excluding missing tail numbers. Top 50 per year; not fleet utilization hours."
        />
        <Plot
          title="Aircraft Delay Transitions"
          kicker="H41 · CONNECTED OBSERVED LEGS"
          rows={transitions}
          option={cc.heat(transitions, 'next_departure_group', 'arrival_group', 'count')}
          height={430}
          note="Previous arrival-delay group × next departure-delay group on the same tail. Legs ordered by scheduled UTC, same connecting airport, valid actual timestamps, next actual departure 0–24 hours after the previous departure. Association within covered records, not proof of delay propagation or a complete aircraft rotation."
        />
      </div>
      <section className="panel flight-records">
        <h2>Flight Explorer</h2>
        <p>
          H42 · Up to 250 recent clean flight records per reference year. Search this bounded
          sample; select a row to inspect its timing offsets and available UTC events.
        </p>
        <input
          type="search"
          aria-label="Search flight records"
          placeholder="Flight number, airline, tail or airport…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setFlight(null)
          }}
        />
        {!flights.length && (
          <p className="notice">
            Flight-level supplement is not loaded. Run the advanced profiling and snapshot binding
            steps.
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Date',
                  'Airline',
                  'Flight',
                  'Origin',
                  'Destination',
                  'Tail',
                  'Dep delay',
                  'Arr delay',
                  'Inspect',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sample.map((r, i) => (
                <tr key={i}>
                  {[
                    'date',
                    'carrier',
                    'flight_number',
                    'origin',
                    'dest',
                    'tail',
                    'dep_delay',
                    'arr_delay',
                  ].map((k) => (
                    <td key={k}>{String(r[k] ?? '—')}</td>
                  ))}
                  <td>
                    <button
                      className="text-button"
                      onClick={() => setFlight(r)}
                      aria-label={`Inspect flight ${r.carrier} ${r.flight_number}`}
                    >
                      Timeline
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {flight && (
          <div className="flight-detail" role="status">
            <b>
              {String(flight.carrier)} {String(flight.flight_number)} · {String(flight.origin)} →{' '}
              {String(flight.dest)}
            </b>
            {clocks.map(([k, name]) => (
              <p key={k}>
                {name}: {utc(flight[k] as string | undefined)}
              </p>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
