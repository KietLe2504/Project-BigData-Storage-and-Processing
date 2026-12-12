import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as echarts from 'echarts/core'
import {
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  HeatmapChart,
  TreemapChart,
  SankeyChart,
  BoxplotChart,
  RadarChart,
} from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  VisualMapComponent,
  AriaComponent,
  MarkLineComponent,
  PolarComponent,
  RadarComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import {
  DownloadSimple,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowCounterClockwise,
  ArrowsOut,
  Info,
  X,
} from '@phosphor-icons/react'
import { Button } from './ui/button'
import { Sheet } from './ui/dialog'
import { COLORS, fmt, LABELS, type Row } from '../data'
echarts.use([
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  HeatmapChart,
  TreemapChart,
  SankeyChart,
  BoxplotChart,
  RadarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  VisualMapComponent,
  AriaComponent,
  MarkLineComponent,
  PolarComponent,
  RadarComponent,
  CanvasRenderer,
])
const readableAxis = {
  axisLabel: { color: '#c1cfdd' },
  nameTextStyle: { color: '#c1cfdd' },
  axisLine: { lineStyle: { color: '#6f8798' } },
  axisTick: { lineStyle: { color: '#6f8798' } },
  splitLine: { lineStyle: { color: '#ffffff12' } },
}
echarts.registerTheme('aerodata', {
  categoryAxis: readableAxis,
  valueAxis: readableAxis,
  timeAxis: readableAxis,
  logAxis: readableAxis,
  visualMap: { textStyle: { color: '#c1cfdd' } },
})
export type Option = EChartsCoreOption
export function Chart({
  title,
  kicker,
  option,
  note,
  rows = [],
  height = 330,
  zoom = false,
  expandable = true,
  onSelect,
  controls,
}: {
  title: string
  kicker?: string
  option: Option
  note: string
  rows?: Row[]
  height?: number
  zoom?: boolean
  expandable?: boolean
  onSelect?: (row: Row) => void
  controls?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null),
    instance = useRef<echarts.EChartsType | null>(null)
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const series = (Array.isArray(option.series) ? option.series : [option.series]).filter(
    Boolean,
  ) as { type?: string }[]
  const yAxis = (Array.isArray(option.yAxis) ? option.yAxis[0] : option.yAxis) as
    | { type?: string; data?: unknown[] }
    | undefined
  const horizontal = series.some((s) => s.type === 'bar') && yAxis?.type === 'category'
  const chartHeight = horizontal
    ? Math.max(height, (yAxis?.data?.length || rows.length) * 34 + 100)
    : series.some((s) => s.type === 'scatter')
      ? Math.max(height, 390)
      : height
  const kind = series.some((s) => s.type === 'scatter')
    ? 'scatter'
    : horizontal
      ? 'horizontal-bar'
      : series[0]?.type || 'other'
  useEffect(() => {
    if (!ref.current) return
    let chart: echarts.EChartsType
    try {
      chart = echarts.init(ref.current, 'aerodata')
      instance.current = chart
    } catch {
      setFailed(true)
      return
    }
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      chart.dispose()
      instance.current = null
    }
  }, [])
  useEffect(() => {
    const small = window.innerWidth < 600
    instance.current?.setOption(
      {
        color: COLORS,
        useUTC: true,
        backgroundColor: 'transparent',
        textStyle: {
          color: '#a4b3ce',
          fontFamily: 'Aero Inter, Inter, Segoe UI, sans-serif',
          fontSize: 12,
        },
        animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
        animationDuration: 200,
        animationDurationUpdate: 180,
        aria: {
          enabled: true,
          label: { description: title + '. ' + note },
          decal: { show: false },
        },
        grid: { left: small ? 46 : 62, right: 22, top: 38, bottom: 62 },
        legend: { type: 'scroll', bottom: 0, textStyle: { color: '#a4b3ce', fontSize: 12 } },
        ...option,
        tooltip: {
          trigger: 'axis',
          renderMode: 'richText',
          confine: true,
          backgroundColor: '#18243b',
          borderColor: '#62779b',
          textStyle: { color: '#edf2ff' },
          ...((option.tooltip as object) || {}),
        },
      },
      true,
    )
  }, [option, title, note])
  useEffect(() => {
    const chart = instance.current
    if (!chart || !onSelect) return
    const handler = (event: unknown) => {
      const e = event as { name?: string; dataIndex?: number }
      const row = rows.find((r) =>
        ['carrier', 'origin', 'dest', 'code'].some((k) => r[k] === e.name),
      )
      if (row) onSelect(row)
    }
    chart.on('click', handler)
    return () => {
      chart.off('click', handler)
    }
  }, [rows, onSelect])
  function changeZoom(delta: number) {
    const chart = instance.current
    if (!chart) return
    const option = chart.getOption() as { dataZoom?: { start?: number; end?: number }[] }
    const old = option.dataZoom?.[0] || {}
    chart.dispatchAction({
      type: 'dataZoom',
      start: Math.max(0, Math.min(90, (old.start || 0) + delta)),
      end: old.end ?? 100,
    })
  }
  return (
    <section className="panel chart-panel">
      <div className="panel-head">
        <div>
          {kicker && <p className="eyebrow">{kicker}</p>}
          <h2>{title}</h2>
        </div>
        <div className="chart-actions">
          <Sheet
            title={'Data · ' + title}
            trigger={
              <Button size="icon" variant="ghost" aria-label={'Information ' + title}>
                <Info />
              </Button>
            }
          >
            {kicker && <p>{kicker}</p>}
            <p className="inspector-note">{note}</p>
            <h3>Chart data</h3>
            <div className="table-scroll">
              <table>
                <tbody>
                  {rows.slice(0, 30).map((row, i) => (
                    <tr key={i}>
                      {Object.entries(row).map(([k, v]) => (
                        <td key={k}>
                          {LABELS[k] || k}: {fmt(v, k)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 30 && (
              <p>First 30 rows; use the data table and CSV export for the full scope.</p>
            )}
          </Sheet>
          {expandable && (
            <Dialog.Root open={expanded} onOpenChange={setExpanded}>
              <Dialog.Trigger asChild>
                <Button size="icon" variant="ghost" aria-label={'Expand ' + title}>
                  <ArrowsOut />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="sheet-overlay" />
                <Dialog.Content className="chart-expanded-content">
                  <div className="chart-expanded-heading">
                    <Dialog.Title>{title}</Dialog.Title>
                    <Dialog.Close asChild>
                      <Button size="icon" aria-label="Close chart">
                        <X />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <Dialog.Description className="sr-only">{note}</Dialog.Description>
                  <Chart
                    title={title}
                    kicker={kicker}
                    option={option}
                    note={note}
                    rows={rows}
                    height={Math.max(330, window.innerHeight * 0.62)}
                    zoom={zoom}
                    expandable={false}
                  />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
          {zoom && (
            <>
              <Button
                size="icon"
                variant="ghost"
                aria-label={'Zoom in ' + title}
                onClick={() => changeZoom(15)}
              >
                <MagnifyingGlassPlus />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={'Zoom out ' + title}
                onClick={() => changeZoom(-15)}
              >
                <MagnifyingGlassMinus />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={'Reset ' + title}
                onClick={() =>
                  instance.current?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 })
                }
              >
                <ArrowCounterClockwise />
              </Button>
            </>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={'Export PNG ' + title}
            onClick={() => {
              const href = instance.current?.getDataURL({
                pixelRatio: 2,
                backgroundColor: '#182526',
              })
              if (href) {
                const a = document.createElement('a')
                a.href = href
                a.download = 'aero-chart.png'
                a.click()
              }
            }}
          >
            <DownloadSimple />
          </Button>
        </div>
      </div>
      {controls && <div className="chart-controls">{controls}</div>}
      <figure>
        <div
          ref={ref}
          role="img"
          aria-label={title + '. ' + note}
          style={{ height: chartHeight }}
          data-testid="aero-chart"
          data-chart-kind={kind}
        />
        {failed && <p role="status">Unable to load the chart. Open ⓘ to view its data table.</p>}
        <figcaption className="sr-only">{note}</figcaption>
      </figure>
    </section>
  )
}
export const axis = (label = '') => ({
  type: 'value',
  name: label,
  nameTextStyle: { color: '#a4b3ce' },
  axisLabel: { color: '#a4b3ce' },
  splitLine: { lineStyle: { color: '#2b3b57', opacity: 0.55 } },
  axisLine: { lineStyle: { color: '#364967' } },
})
export function line(rows: Row[], x: string, fields: [string, string][], percent = false): Option {
  return {
    tooltip: { trigger: 'axis', renderMode: 'richText' },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: rows.map((r) => r[x]),
      axisLabel: { color: '#a4b3ce', hideOverlap: true },
    },
    yAxis: {
      ...axis(),
      axisLabel: { color: '#a4b3ce', formatter: percent ? '{value}%' : undefined },
    },
    dataZoom: [
      { type: 'inside', start: 0, end: 100, filterMode: 'none' },
      {
        type: 'slider',
        height: 12,
        bottom: 27,
        borderColor: 'transparent',
        fillerColor: '#879dff22',
      },
    ],
    series: fields.map(([key, name], i) => ({
      name,
      type: 'line',
      connectNulls: false,
      smooth: false,
      showSymbol: rows.length < 60,
      symbolSize: 5,
      data: rows.map((r) => {
        const n = numValue(r[key])
        return n === null ? null : percent ? n * 100 : n
      }),
      itemStyle: {
        color: /on_time|otp_/.test(key)
          ? COLORS[1]
          : /delayed60|cancel/.test(key)
            ? COLORS[3]
            : /delay|average7/.test(key)
              ? COLORS[2]
              : COLORS[i],
      },
      lineStyle: { width: 2.5 },
      areaStyle: i === 0 && fields.length === 1 ? { opacity: 0.1 } : undefined,
    })),
  }
}
function numValue(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
export function bars(rows: Row[], label: string, metric: string, horizontal = false): Option {
  const valueAxis = {
    ...axis(),
    axisLabel: { color: '#a4b3ce', formatter: (v: number) => fmt(v, metric) },
  }
  const category = {
    type: 'category',
    data: rows.map((r) => String(r[label] ?? '')),
    axisLabel: {
      color: '#c1cbe0',
      hideOverlap: !horizontal,
      ...(horizontal ? { interval: 0, width: 155, overflow: 'break' } : {}),
    },
  }
  return {
    xAxis: horizontal ? valueAxis : category,
    yAxis: horizontal ? { ...category, inverse: true } : valueAxis,
    grid: {
      left: horizontal
        ? Math.min(180, Math.max(82, ...rows.map((r) => String(r[label] ?? '').length * 7 + 14)))
        : 60,
      right: 36,
      top: 28,
      bottom: 55,
      containLabel: false,
    },
    series: [
      {
        type: 'bar',
        name: LABELS[metric] || metric,
        barMaxWidth: 34,
        itemStyle: {
          borderRadius: horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0],
          color: /cancel/.test(metric)
            ? '#a78bfa'
            : /delay/.test(metric)
              ? COLORS[2]
              : /otp_/.test(metric)
                ? COLORS[1]
                : COLORS[0],
        },
        data: rows.map((r) => numValue(r[metric])),
      },
    ],
  }
}
export function donut(labels: string[], values: (number | null)[]): Option {
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  return {
    legend: {
      bottom: 0,
      type: 'scroll',
      formatter: (name: string) =>
        `${name} · ${total ? (((values[labels.indexOf(name)] ?? 0) / total) * 100).toFixed(1) : '0'}%`,
    },
    tooltip: { trigger: 'item', renderMode: 'richText' },
    series: [
      {
        type: 'pie',
        radius: ['58%', '78%'],
        center: ['50%', '45%'],
        avoidLabelOverlap: true,
        label: {
          show: true,
          position: 'inside',
          formatter: '{d}%',
          color: '#08131d',
          fontWeight: 750,
          fontSize: 12,
        },
        tooltip: { formatter: '{b}: {c} ({d}%)' },
        emphasis: { label: { show: true, fontSize: 18, fontWeight: 'bold', color: '#edf2ff' } },
        data: labels.map((name, i) => ({
          name,
          value: values[i] ?? 0,
          itemStyle: { color: COLORS[[1, 2, 3][i] ?? i] },
        })),
      },
    ],
  }
}
export function sankey(rows: Row[]): Option {
  const nodes = new Set<string>()
  const links = rows.slice(0, 20).map((r) => {
    const source = 'From · ' + r.origin,
      target = 'To · ' + r.dest
    nodes.add(source)
    nodes.add(target)
    return { source, target, value: r.flights }
  })
  return {
    tooltip: { trigger: 'item', renderMode: 'richText' },
    series: [
      {
        type: 'sankey',
        data: [...nodes].map((name) => ({ name })),
        links,
        left: 5,
        right: 80,
        top: 15,
        bottom: 15,
        nodeGap: 14,
        label: { color: '#c6d0e7', fontSize: 12 },
        lineStyle: { color: 'gradient', opacity: 0.3 },
      },
    ],
  }
}
