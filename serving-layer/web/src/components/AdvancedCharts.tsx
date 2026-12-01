import * as echarts from 'echarts/core'
import { histogramBins } from './distributionMath'
import {
  ChordChart,
  ThemeRiverChart,
  SunburstChart,
  GraphChart,
  ParallelChart,
  GaugeChart,
  CustomChart,
} from 'echarts/charts'
import { CalendarComponent, ParallelComponent, SingleAxisComponent } from 'echarts/components'
import { axis, type Option } from './Chart'
import { COLORS, num, type Row } from '../data'
echarts.use([
  ChordChart,
  ThemeRiverChart,
  SunburstChart,
  GraphChart,
  ParallelChart,
  GaugeChart,
  CustomChart,
  CalendarComponent,
  ParallelComponent,
  SingleAxisComponent,
])

export function calendar(rows: Row[], year: number, metric = 'cancel_rate'): Option {
  const multiplier = metric === 'flights' ? 1 : 100
  const values = rows
    .filter((r) => num(r[metric]) !== null)
    .map((r) => [
      `${year}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`,
      Number(r[metric]) * multiplier,
    ])
  const max = Math.max(0.01, ...values.map((v) => Number(v[1])))
  return {
    legend: { show: false },
    tooltip: { trigger: 'item' },
    calendar: {
      range: String(year),
      top: 50,
      left: 55,
      right: 22,
      bottom: 70,
      cellSize: ['auto', 16],
      yearLabel: { show: false },
      dayLabel: { firstDay: 1, color: '#a4b3ce' },
      monthLabel: {
        color: '#a4b3ce',
        nameMap: Array.from({ length: 12 }, (_, i) =>
          new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(
            new Date(Date.UTC(2024, i, 1)),
          ),
        ),
      },
      itemStyle: { color: '#152138', borderColor: '#090e1c', borderWidth: 3 },
      splitLine: { lineStyle: { color: '#344665' } },
    },
    visualMap: {
      min: 0,
      max,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      text: [`${max.toFixed(1)}${multiplier === 100 ? '%' : ''}`, '0'],
      textStyle: { color: '#a4b3ce' },
      inRange: { color: ['#20334f', '#ad78ab', '#f58ba5'] },
    },
    series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: values }],
  }
}

export { hierarchy, type TreeNode } from './hierarchy'
import type { TreeNode } from './hierarchy'
export function sunburst(tree: TreeNode[]): Option {
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    series: [
      {
        type: 'sunburst',
        data: tree,
        radius: [0, '91%'],
        sort: 'desc',
        nodeClick: 'rootToNode',
        emphasis: { focus: 'ancestor' },
        label: { color: '#edf2ff', fontSize: 11, minAngle: 8 },
        itemStyle: { borderColor: '#111b2d', borderWidth: 2 },
        levels: [
          {},
          { label: { rotate: 'tangential' } },
          { label: { rotate: 'radial' } },
          { label: { show: false } },
        ],
      },
    ],
  }
}
export function river(rows: Row[]): Option {
  const totals = new Map<string, number>()
  rows.forEach((r) =>
    totals.set(String(r.carrier), (totals.get(String(r.carrier)) || 0) + Number(r.flights)),
  )
  const chosen = [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([c]) => c)
  const months = [
    ...new Set(rows.map((r) => `${r.year}-${String(r.month).padStart(2, '0')}-01`)),
  ].sort()
  const names = [...chosen, ...(totals.size > chosen.length ? ['Other airlines'] : [])]
  const data = months.flatMap((month) =>
    names.map((name) => [
      month,
      rows
        .filter(
          (r) =>
            `${r.year}-${String(r.month).padStart(2, '0')}-01` === month &&
            (name === 'Other airlines' ? !chosen.includes(String(r.carrier)) : r.carrier === name),
        )
        .reduce((s, r) => s + Number(r.flights), 0),
      name,
    ]),
  )
  return {
    tooltip: { trigger: 'axis' },
    singleAxis: {
      type: 'time',
      top: 30,
      bottom: 60,
      left: 25,
      right: 25,
      axisLabel: { color: '#a4b3ce', hideOverlap: true },
      axisLine: { lineStyle: { color: '#344665' } },
    },
    series: [
      {
        type: 'themeRiver',
        coordinateSystem: 'singleAxis',
        data,
        label: { show: false },
        emphasis: { focus: 'series' },
        boundaryGap: ['12%', '12%'],
      },
    ],
  }
}
export function parallel(rows: Row[]): Option {
  const fields = [
    'flights',
    'avg_arr_delay_net',
    'delay15_rate',
    'cancel_rate',
    'delay_coverage_rate',
  ]
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    parallel: { left: 45, right: 40, top: 70, bottom: 35 },
    parallelAxis: fields.map((_, i) => ({
      dim: i,
      name: [
        'Flights',
        'Mean delay · min',
        'Delay ≥15 min · %',
        'Cancelled · %',
        'Delay coverage · %',
      ][i],
      ...(i > 1 ? { min: 0, max: 100 } : {}),
      axisLabel: { color: '#a4b3ce', fontSize: 11 },
      nameTextStyle: { color: '#c6d0e7' },
      axisLine: { lineStyle: { color: '#62779b' } },
    })),
    series: [
      {
        type: 'parallel',
        lineStyle: { color: COLORS[0], opacity: 0.5, width: 1.5 },
        emphasis: { lineStyle: { width: 4, opacity: 1 } },
        data: rows
          .filter((r) => fields.every((k) => num(r[k]) !== null))
          .slice(0, 20)
          .map((r) => ({
            name: r.origin,
            value: fields.map((k, i) => Number(r[k]) * (i > 1 ? 100 : 1)),
          })),
      },
    ],
  }
}
export function radar(rows: Row[]): Option {
  return {
    tooltip: { trigger: 'item' },
    radar: {
      radius: '66%',
      center: ['50%', '49%'],
      indicator: ['On time', 'Not cancelled', 'Delay sample', 'Below 15 min', 'Below 60 min'].map(
        (name) => ({
          name,
          max: 100,
        }),
      ),
      axisName: { color: '#c6d0e7', fontSize: 11 },
      splitArea: { areaStyle: { color: ['#152138', '#19263c'] } },
      splitLine: { lineStyle: { color: '#344665' } },
    },
    series: [
      {
        type: 'radar',
        data: rows
          .filter(
            (r) =>
              num(r.arr_n)! > 0 && num(r.otp_operated) !== null && num(r.severe60_rate) !== null,
          )
          .slice(0, 3)
          .map((r) => ({
            name: r.carrier,
            value: [
              Number(r.otp_operated) * 100,
              (1 - Number(r.cancel_rate)) * 100,
              (Number(r.arr_n) / Number(r.flights)) * 100,
              (1 - Number(r.delay15_rate)) * 100,
              (1 - Number(r.severe60_rate)) * 100,
            ],
            areaStyle: { opacity: 0.1 },
          })),
      },
    ],
  }
}
export function network(rows: Row[], chord = false): Option {
  const weights = new Map<string, number>()
  rows.forEach((r) =>
    [r.origin, r.dest].forEach((c) =>
      weights.set(String(c), (weights.get(String(c)) || 0) + Number(r.flights)),
    ),
  )
  const airports = [...weights]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([c]) => c)
  const links = rows
    .filter((r) => airports.includes(String(r.origin)) && airports.includes(String(r.dest)))
    .slice(0, 80)
  const max = Math.max(1, ...weights.values())
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    series: [
      {
        type: chord ? 'chord' : 'graph',
        ...(chord
          ? { radius: ['65%', '75%'], padAngle: 4 }
          : {
              layout: 'circular',
              roam: true,
              draggable: true,
              circular: { rotateLabel: false },
              symbolSize: 20,
            }),
        data: airports.map((name, i) => ({
          name,
          id: name,
          symbolSize: 12 + 28 * Math.sqrt(weights.get(name)! / max),
          itemStyle: { color: COLORS[i % COLORS.length] },
        })),
        links: links.map((r) => ({ source: r.origin, target: r.dest, value: r.flights })),
        label: {
          show: true,
          color: '#edf2ff',
          fontSize: 12,
          position: chord ? 'outside' : 'right',
        },
        lineStyle: { color: 'source', opacity: chord ? 0.35 : 0.3, curveness: 0.18 },
        emphasis: { focus: 'adjacency' },
        edgeSymbol: chord ? undefined : ['none', 'arrow'],
      },
    ],
  }
}
export function waterfall(raw: Row, quality: Row): Option {
  const input = Number(raw.raw),
    valid = Number(raw.valid_required),
    clean = Number(quality.clean)
  return {
    tooltip: { trigger: 'axis' },
    legend: { show: false },
    xAxis: {
      type: 'category',
      data: ['Raw', 'Missing required fields', 'Valid-to-clean difference', 'Clean'],
      axisLabel: { hideOverlap: true },
    },
    yAxis: axis('Records'),
    series: [
      {
        type: 'bar',
        stack: 'records',
        silent: true,
        itemStyle: { color: 'transparent' },
        emphasis: { itemStyle: { color: 'transparent' } },
        data: [0, valid, clean, 0],
      },
      {
        type: 'bar',
        name: 'Records',
        stack: 'records',
        barMaxWidth: 55,
        label: { show: true, position: 'top', color: '#c6d0e7', formatter: '{c}' },
        data: [input, input - valid, valid - clean, clean].map((value, i) => ({
          value,
          itemStyle: { color: COLORS[[0, 3, 2, 1][i]] },
        })),
      },
    ],
  }
}
export function etlSankey(raw: Row, quality: Row): Option {
  const input = Number(raw.raw),
    valid = Number(raw.valid_required),
    clean = Number(quality.clean)
  const links = [
    { source: 'Raw', target: 'Required fields valid', value: valid },
    { source: 'Raw', target: 'Missing required fields', value: input - valid },
    { source: 'Required fields valid', target: 'Clean', value: clean },
    { source: 'Required fields valid', target: 'Valid-to-clean difference', value: valid - clean },
  ].filter((r) => r.value > 0)
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    series: [
      {
        type: 'sankey',
        left: 5,
        right: 110,
        top: 20,
        bottom: 25,
        data: [...new Set(links.flatMap((r) => [r.source, r.target]))].map((name) => ({ name })),
        links,
        label: { color: '#edf2ff', fontSize: 12 },
        lineStyle: { color: 'gradient', opacity: 0.35 },
      },
    ],
  }
}
export function missing(rows: Row[]): Option {
  const fields = Object.keys(rows[0] || {}).filter((k) => !['year', 'clean'].includes(k))
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    grid: { left: 55, right: 25, top: 30, bottom: 130 },
    xAxis: { type: 'category', data: fields, axisLabel: { rotate: 45, fontSize: 10 } },
    yAxis: { type: 'category', data: rows.map((r) => r.year) },
    visualMap: {
      min: 0,
      max: 100,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      text: ['100%', '0%'],
      textStyle: { color: '#a4b3ce' },
      inRange: { color: ['#19334e', '#f5bd6b', '#f58ba5'] },
    },
    series: [
      {
        type: 'heatmap',
        data: rows.flatMap((r, i) =>
          fields.map((f, j) => ({
            name: `${r.year} · ${f}`,
            value: [j, i, (Number(r[f]) / Number(r.clean)) * 100],
          })),
        ),
        itemStyle: { borderWidth: 2, borderColor: '#111b2d' },
      },
    ],
  }
}
export function gauge(value: number | null): Option {
  return {
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'gauge',
        min: 0,
        max: 100,
        startAngle: 210,
        endAngle: -30,
        progress: { show: true, width: 15, itemStyle: { color: COLORS[1] } },
        axisLine: { lineStyle: { width: 15, color: [[1, '#283851']] } },
        splitLine: { lineStyle: { color: '#62779b' }, length: 10 },
        axisTick: { show: false },
        axisLabel: { color: '#a4b3ce', distance: 20, fontSize: 11 },
        pointer: { itemStyle: { color: '#edf2ff' }, width: 4 },
        anchor: { show: true, itemStyle: { color: COLORS[1] } },
        detail: { formatter: '{value}%', color: '#edf2ff', fontSize: 28, offsetCenter: [0, '50%'] },
        title: { color: '#a4b3ce', offsetCenter: [0, '78%'], fontSize: 12 },
        data:
          value === null
            ? []
            : [{ name: 'HDFS storage used', value: Math.round(value * 100) / 100 }],
      },
    ],
  }
}
export function histogram(rows: Row[]): { option: Option; rows: Row[] } {
  const grouped = histogramBins(rows)
  return {
    rows: grouped,
    option: {
      tooltip: { trigger: 'axis' },
      legend: { show: false },
      xAxis: {
        type: 'category',
        data: grouped.map((r) => `${r.bucket}…${r.bucket + 5}`),
        axisLabel: { hideOverlap: true },
      },
      yAxis: axis('Delay sample'),
      dataZoom: [{ type: 'inside' }, { type: 'slider', height: 12, bottom: 20 }],
      series: [
        {
          type: 'bar',
          name: 'Flights per 5-minute bin',
          data: grouped.map((r) => r.n),
          itemStyle: { color: COLORS[2] },
          barCategoryGap: '5%',
        },
      ],
    },
  }
}
export function violin(rows: Row[]): Option {
  const groups = new Map<string, Row[]>()
  rows.forEach((r) => groups.set(String(r.carrier), [...(groups.get(String(r.carrier)) || []), r]))
  const selected = [...groups]
    .sort(
      (a, b) =>
        b[1].reduce((s, r) => s + Number(r.n), 0) - a[1].reduce((s, r) => s + Number(r.n), 0),
    )
    .slice(0, 5)
  const curves = selected.map(([, items]) => {
    const n = items.reduce((s, r) => s + Number(r.n), 0)
    const curve = Array.from({ length: 61 }, (_, i) => {
      const y = -60 + i * 5
      return {
        y,
        d:
          items.reduce(
            (s, r) => s + Number(r.n) * Math.exp(-0.5 * ((y - Number(r.bucket) - 2.5) / 10) ** 2),
            0,
          ) /
          (n * 10 * Math.sqrt(2 * Math.PI)),
      }
    })
    const max = Math.max(...curve.map((p) => p.d))
    return curve.map((p) => ({ ...p, d: p.d / (max || 1) }))
  })
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    xAxis: { type: 'category', data: selected.map(([c]) => c) },
    yAxis: { ...axis('Delay · min'), min: -60, max: 240 },
    series: [
      {
        type: 'custom',
        data: selected.map(([name, items], i) => ({
          name,
          value: [i, items.reduce((s, r) => s + Number(r.n), 0)],
        })),
        renderItem: (
          p: { dataIndex: number },
          api: { coord: (values: number[]) => number[]; size: (values: number[]) => number[] },
        ) => {
          const half = api.size([1, 0])[0] * 0.36,
            curve = curves[p.dataIndex]
          const points = [
            ...curve.map((p) => {
              const [x, y] = api.coord([pIndex(), p.y])
              return [x - p.d * half, y]
            }),
            ...curve
              .slice()
              .reverse()
              .map((p) => {
                const [x, y] = api.coord([pIndex(), p.y])
                return [x + p.d * half, y]
              }),
          ]
          function pIndex() {
            return p.dataIndex
          }
          return {
            type: 'polygon',
            shape: { points },
            style: {
              fill: COLORS[p.dataIndex % COLORS.length],
              opacity: 0.65,
              stroke: '#c6d0e7',
              lineWidth: 1,
            },
          }
        },
      },
    ],
  }
}

/** Preserve actual elapsed time between monitoring samples, including collection gaps. */
export function monitoringLine(rows: Row[], fields: [string, string][], unit: string): Option {
  return {
    useUTC: true,
    tooltip: { trigger: 'axis' },
    grid: { left: 62, right: 24, top: 38, bottom: 94 },
    xAxis: {
      type: 'time',
      name: 'UTC time',
      nameLocation: 'middle',
      nameGap: 30,
      axisLabel: {
        hideOverlap: true,
        color: '#a4b3ce',
        formatter: (value: number) =>
          new Intl.DateTimeFormat('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            timeZone: 'UTC',
          }).format(new Date(value)),
      },
    },
    yAxis: axis(unit),
    dataZoom: [
      { type: 'inside', filterMode: 'none' },
      { type: 'slider', height: 12, bottom: 25 },
    ],
    series: fields.map(([key, name], i) => ({
      name,
      type: 'line',
      connectNulls: false,
      showSymbol: rows.length < 60,
      symbolSize: 5,
      data: rows.map((row) => [Date.parse(String(row.period)), num(row[key])]),
      itemStyle: { color: COLORS[i] },
      lineStyle: { width: 2.5 },
      areaStyle: fields.length === 1 ? { opacity: 0.1 } : undefined,
    })),
  }
}
