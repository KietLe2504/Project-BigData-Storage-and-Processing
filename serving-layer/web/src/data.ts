import type { components } from './api-schema'
export type Envelope = components['schemas']['Envelope']
export type Dataset = components['schemas']['Dataset']
export type Meta = components['schemas']['Meta']
export type Row = Record<string, unknown>
export const COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#a5b4fc', '#22d3ee']
export const LABELS: Record<string, string> = {
  flights: 'Flights',
  otp_scheduled: 'Scheduled OTP',
  severe60_rate: 'Delay ≥60 min',
  divert_rate: 'Diversion rate',
  diverted: 'Diverted',
  flights_per_day: 'Flights / day with data',
  destinations: 'Distinct destinations',
  state: 'State',
  origin_state: 'Origin state',
  dest_state: 'Destination state',
  bucket: 'Bin start · min',
  csv_bytes: 'CSV · byte',
  parquet_bytes: 'Parquet · byte',
  csv_mib: 'CSV · MiB',
  parquet_mib: 'Parquet · MiB',
  ops_per_second: 'Operations / second',
  storage_bytes: 'Storage · byte',
  data_bytes: 'Logical data · byte',
  raw: 'Raw records',
  valid_required: 'Required fields valid',
  clean: 'Clean records',
  mean_flights: 'Mean flights / window',
  min_flights: 'Minimum / window',
  max_flights: 'Maximum / window',
  windows: 'Windows with data',
  avg_dep_delay_pos: 'Mean positive delay (min)',
  delay_coverage_rate: 'Delay sample coverage',
  route: 'Routes',
  day: 'UTC day',
  hour: 'UTC time',
  otp_operated: 'On-time rate',
  otp_departure: 'On-time departure',
  delay15_rate: 'Delay ≥15 min',
  cancel_rate: 'Cancellation rate',
  avg_arr_delay_net: 'Mean arrival delay',
  avg_air_gain: 'Delay recovered (min)',
  hhi: 'Airline concentration (HHI)',
  reliability_score: 'Reliability score',
  carrier: 'Airlines',
  origin: 'Origin airport',
  dest: 'Destination airport',
  code: 'Code',
  name: 'Name',
  period: 'Period',
  year: 'Year',
  month: 'Month',
  on_time: 'Delay <15 min',
  delayed15: 'Delay ≥15 min',
  delayed60: 'Delay ≥60 min',
  cancelled: 'Cancelled',
  dep_n: 'Valid delay sample',
  sum_dep_delay: 'Total positive delay',
  window_start_utc: 'Start · UTC',
  window_end_utc: 'End · UTC',
  revision: 'Revision',
  ingested_at: 'Aggregate write · UTC',
  source: 'Source',
  pipeline_id: 'Pipeline',
  scope: 'Aggregation level',
  departures: 'Departures',
  arrivals: 'Arrivals',
  connections: 'Connections',
  population: 'Population',
  var: 'Delay type',
  q1: 'Q1',
  median: 'Median',
  q3: 'Q3',
  n: 'Sample',
  min: 'Minimum',
  max: 'Maximum',
  below_range: 'Samples below −60 min',
  above_range: 'Samples ≥240 min',
  provenance: 'Statistics source',
  missing_delay: 'Missing valid delay',
  requests_used: 'Requests used',
  request_limit: 'Request limit',
  budget_period: 'UTC budget month',
  peer: 'Connected airport',
  outbound: 'Outbound',
  inbound: 'Inbound',
  whisker_low: 'Lower whisker',
  whisker_high: 'Upper whisker',
  collection: 'Collection',
  documents: 'Documents',
  group: 'Group',
  average7: '7-day average',
}
export const SCOPES: Record<string, string> = {
  all: 'Overall',
  carrier: 'Airlines',
  origin: 'Origin airport',
  dest: 'Destination airport',
  carrier_origin: 'Airline × origin airport',
  carrier_dest: 'Airline × destination airport',
  origin_dest: 'Routes',
  carrier_origin_dest: 'Airline × route',
}
export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
export function fmt(v: unknown, key = ''): string {
  if (typeof v === 'number' && !Number.isFinite(v)) return '—'
  const n = num(v)
  if (n === null) return v == null ? '—' : String(v)
  if (/rate|otp_/.test(key))
    return new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(n)
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: /delay|score|median|q1|q3|mean_flights|per_second|_mib/.test(key)
      ? 1
      : 0,
  }).format(n)
}
export function utc(value: unknown) {
  if (typeof value !== 'string') return 'Unknown'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return (
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'short',
      timeStyle: 'medium',
      timeZone: 'UTC',
      hour12: false,
    }).format(d) + ' UTC'
  )
}
export async function request(path: string, signal?: AbortSignal): Promise<Envelope> {
  const res = await fetch('/api/v1/' + path, { signal })
  if (!res.ok) {
    let message = 'Unable to load data'
    try {
      message = (await res.json()).detail || message
    } catch {
      /* no raw server error */
    }
    throw new Error(message)
  }
  return res.json()
}
export const FILTER_KEYS = [
  'years',
  'months',
  'carrier',
  'origin',
  'dest',
  'grain',
  'metric',
  'minimum',
  'top',
  'kind',
  'code',
  'peer',
  'direction',
  'var',
  'population',
  'q',
  'sort',
  'order',
  'page',
  'page_size',
]
export const STREAM_KEYS = [
  'source',
  'pipeline',
  'scope',
  'hours',
  'start',
  'end',
  'window',
  'carrier',
  'origin',
  'dest',
  'limit',
  'page',
  'page_size',
  'q',
  'sort',
  'order',
]
export function apiParams(params: URLSearchParams, stream = false) {
  const out = new URLSearchParams()
  for (const key of stream ? STREAM_KEYS : FILTER_KEYS) {
    const value = params.get(key)
    if (value) out.set(key, value)
  }
  return out
}
