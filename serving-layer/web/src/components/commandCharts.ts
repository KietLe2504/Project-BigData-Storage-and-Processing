import { axis, type Option } from './Chart'
import { COLORS, fmt, num, type Row } from '../data'

export const SEMANTIC = {
  volume: '#38bdf8',
  ontime: '#34d399',
  delay: '#fbbf24',
  severe: '#fb7185',
  cancelled: '#a78bfa',
  diverted: '#a5b4fc',
  missing: '#64748b',
}

function categoryColor(name: string) {
  let hash = 0
  for (const c of name) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]
}
export function tree(rows: Row[], dim: string): Option {
  const sorted = [...rows]
    .filter((r) => (num(r.flights) ?? 0) > 0)
    .sort((a, b) => Number(b.flights) - Number(a.flights))
  const data = sorted.slice(0, 12).map((r) => ({
    name: String(r[dim]),
    value: r.flights,
    itemStyle: { color: categoryColor(String(r[dim])) },
  }))
  const other = sorted.slice(12).reduce((n, r) => n + Number(r.flights), 0)
  if (other) data.push({ name: 'Other', value: other, itemStyle: { color: SEMANTIC.missing } })
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'treemap',
        data,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        left: 0,
        right: 0,
        top: 8,
        bottom: 8,
        label: { show: true, color: '#081120', formatter: '{b}\n{c}', fontSize: 13 },
        itemStyle: { gapWidth: 3, borderWidth: 3, borderColor: '#0f1b2d' },
      },
    ],
  }
}
export function heat(rows: Row[], x: string, y: string, value: string): Option {
  const usable = rows.filter((r) => num(r[value]) !== null)
  const xs = [...new Set(usable.map((r) => String(r[x])))].sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    ),
    ys = [...new Set(usable.map((r) => String(r[y])))].sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )
  const rate = /rate|otp/.test(value),
    max = Math.max(1, ...usable.map((r) => Number(r[value]) * (rate ? 100 : 1)))
  return {
    legend: { show: false },
    grid: { left: 65, right: 20, top: 22, bottom: 84 },
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { name: string; value: number[] } }) =>
        `${p.data.name}\n${fmt(p.data.value[2] / (rate ? 100 : 1), value)}`,
    },
    xAxis: { type: 'category', data: xs, axisLabel: { hideOverlap: true } },
    yAxis: { type: 'category', data: ys, axisLabel: { hideOverlap: true } },
    visualMap: {
      min: 0,
      max: rate ? 100 : max,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      inRange: {
        color: rate
          ? ['#173e4a', '#34d399', '#fbbf24', '#fb7185']
          : ['#11283e', '#177da5', '#38bdf8'],
      },
      textStyle: { color: '#b1c0d2' },
    },
    series: [
      {
        type: 'heatmap',
        data: usable.map((r) => ({
          name: `${r[y]} · ${r[x]}`,
          value: [
            xs.indexOf(String(r[x])),
            ys.indexOf(String(r[y])),
            Number(r[value]) * (rate ? 100 : 1),
          ],
        })),
        itemStyle: { borderWidth: 2, borderColor: '#0f1b2d' },
      },
    ],
  }
}
export function bubble(rows: Row[], dim: string, stream = false): Option {
  const y =
      stream || dim === 'origin'
        ? 'avg_dep_delay_pos'
        : dim === 'carrier'
          ? 'delay15_rate'
          : 'avg_arr_delay_net',
    size = stream ? 'dep_n' : dim === 'origin' ? 'destinations' : 'arr_n'
  return {
    legend: { show: false },
    grid: { left: 58, right: 28, top: 30, bottom: 50 },
    xAxis: { ...axis('Flights'), nameLocation: 'middle', nameGap: 32, scale: true },
    yAxis: {
      ...axis(y === 'delay15_rate' ? 'Delay rate' : 'Delay · min'),
      scale: true,
      axisLabel: { formatter: (v: number) => fmt(v, y) },
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { name: string; value: number[] } }) =>
        `${p.data.name}
Flights: ${fmt(p.data.value[0])}\n${y === 'delay15_rate' ? 'Delay rate' : 'Delay'}: ${fmt(p.data.value[1], y)} ${y === 'delay15_rate' ? '' : 'min'}\n${size === 'destinations' ? 'Distinct destinations' : 'Sample'}: ${fmt(p.data.value[2])}
Cancelled: ${fmt(p.data.value[3], 'cancel_rate')}\nDelay coverage: ${fmt(p.data.value[4], 'rate')}\nDiverted: ${fmt(p.data.value[5], 'rate')}`,
      // Window metrics retain their own denominators; do not infer missing values.
    },
    series: [
      {
        type: 'scatter',
        data: rows
          .filter((r) => num(r[y]) !== null && num(r[size]) !== null)
          .slice(0, 40)
          .map((r) => ({
            name: String(r[dim]),
            value: [r.flights, r[y], r[size], r.cancel_rate, r.delay_coverage_rate, r.divert_rate],
            itemStyle: {
              color:
                num(r.cancel_rate) === null
                  ? SEMANTIC.missing
                  : Number(r.cancel_rate) > 0.03
                    ? SEMANTIC.cancelled
                    : SEMANTIC.volume,
            },
          })),
        symbolSize: (v: number[]) =>
          8 + 24 * Math.sqrt(v[2] / Math.max(1, ...rows.map((r) => Number(r[size]) || 0))),
        label: { show: true, formatter: '{b}', color: '#b9c9db', position: 'top', fontSize: 11 },
        labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
        emphasis: {
          scale: 1.2,
          label: { show: true, fontSize: 14, backgroundColor: '#102737', padding: 4 },
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: '#ffffff35' },
          label: { show: false },
          data: [
            { type: 'median', valueIndex: 0 },
            { type: 'median', valueIndex: 1 },
          ],
        },
        itemStyle: { opacity: 0.8 },
      },
    ],
  }
}
export function box(rows: Row[], dim: string, stream = false): Option {
  const usable = rows.filter(
    (r) => Number(r.n) >= (stream ? 20 : 30) && (stream || r.reliable === true),
  )
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    xAxis: { type: 'category', data: usable.map((r) => String(r[dim])) },
    yAxis: axis('Delay · min'),
    series: [
      {
        type: 'boxplot',
        data: usable.map((r, i) => ({
          name: String(r[dim]),
          value: [
            stream ? r.min : r.whisker_low,
            r.q1,
            r.median,
            r.q3,
            stream ? r.max : r.whisker_high,
          ],
          itemStyle: { color: '#16354a', borderColor: COLORS[i % COLORS.length] },
        })),
      },
    ],
  }
}
export function parallel(rows: Row[], dim: string, stream = false): Option {
  const keys = stream
    ? ['otp_departure', 'delay_coverage_rate', 'severe60_rate', 'cancel_rate']
    : ['otp_scheduled', 'cancel_rate', 'severe60_rate', 'divert_rate']
  const names = stream
    ? ['OTP dep', 'Coverage', '1 − severe', '1 − cancel']
    : ['OTP sched', '1 − cancel', '1 − severe', '1 − divert']
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    parallel: { left: 45, right: 45, top: 55, bottom: 35 },
    parallelAxis: names.map((name, dim) => ({
      dim,
      name,
      min: 0,
      max: 100,
      axisLabel: { color: '#b1c0d2' },
      nameTextStyle: { color: '#e6eef8' },
      axisLine: { lineStyle: { color: '#5c718e' } },
    })),
    series: [
      {
        type: 'parallel',
        data: rows
          .slice(0, 12)
          .filter((r) =>
            keys.every(
              (k) =>
                num(
                  k === 'severe60_rate' && stream ? Number(r.delayed60) / Number(r.dep_n) : r[k],
                ) !== null,
            ),
          )
          .map((r, i) => ({
            name: String(r[dim]),
            value: keys.map((k, j) => {
              const v =
                k === 'severe60_rate' && stream
                  ? Number(r.delayed60) / Number(r.dep_n)
                  : Number(r[k])
              return (j >= (stream ? 2 : 1) ? 1 - v : v) * 100
            }),
            lineStyle: { color: COLORS[i % COLORS.length], opacity: 0.7, width: 1.5 },
          })),
      },
    ],
  }
}
export function sparse(rows: Row[], key = 'flights'): Option {
  const rate = /rate|otp/.test(key)
  return {
    legend: { show: false },
    grid: { left: 55, right: 22, top: 25, bottom: 55 },
    xAxis: { type: 'time', axisLabel: { hideOverlap: true, color: '#b1c0d2' } },
    yAxis: axis(rate ? '%' : 'Flights / window'),
    tooltip: {
      trigger: 'item',
      formatter: (p: { value: [string, number] }) =>
        `${p.value[0]}\n${fmt(p.value[1] / (rate ? 100 : 1), key)}`,
    },
    series: [
      {
        type: 'scatter',
        name: 'Observation window',
        symbolSize: 8,
        data: rows
          .filter((r) => num(r[key]) !== null)
          .map((r) => [r.period, Number(r[key]) * (rate ? 100 : 1)]),
        itemStyle: { color: SEMANTIC.volume },
      },
    ],
  }
}
export function tail(rows: Row[]): Option {
  return {
    legend: { bottom: 0 },
    xAxis: { type: 'category', data: rows.map((r) => r.carrier) },
    yAxis: axis('Delay · min'),
    series: ['p90', 'p95', 'p99'].map((k, i) => ({
      type: 'scatter',
      name: k.toUpperCase(),
      symbolSize: 8,
      itemStyle: { color: [SEMANTIC.delay, SEMANTIC.severe, SEMANTIC.cancelled][i] },
      data: rows.map((r) => r[k]),
    })),
  }
}
export function bump(rows: Row[]): Option {
  const totals = new Map<string, number>()
  rows.forEach((r) =>
    totals.set(String(r.carrier), (totals.get(String(r.carrier)) || 0) + Number(r.flights)),
  )
  const names = [...totals]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([c]) => c),
    months = [...new Set(rows.map((r) => String(r.month)))].sort((a, b) => Number(a) - Number(b))
  return {
    legend: { bottom: 0 },
    xAxis: { type: 'category', data: months },
    yAxis: { type: 'value', inverse: true, min: 1, minInterval: 1, name: 'OTP rank' },
    series: names.map((name, i) => ({
      name,
      type: 'line',
      connectNulls: false,
      lineStyle: { color: COLORS[i % COLORS.length] },
      data: months.map((m) => {
        const ranked = rows
          .filter((r) => String(r.month) === m && Number(r.arr_n) > 0 && Number(r.flights) >= 1000)
          .sort((a, b) => Number(b.otp_scheduled) - Number(a.otp_scheduled))
        const index = ranked.findIndex((r) => r.carrier === name)
        return index < 0 ? null : index + 1
      }),
    })),
  }
}
