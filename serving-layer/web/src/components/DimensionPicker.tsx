import { useState } from 'react'
import type { Dataset, Row } from '../data'

export function DimensionPicker({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: string[]
  selected: string[]
  onChange: (value: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const choices = [...new Set(options)].filter(Boolean).sort()
  return (
    <details className="dimension-picker">
      <summary>
        {label} <span>{selected.length ? `${selected.length} selected` : 'All · default'}</span>
      </summary>
      <div className="dimension-picker-body">
        <input
          type="search"
          aria-label={`Search ${label}`}
          placeholder="Search code…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="dimension-picker-actions">
          <button type="button" onClick={() => onChange([])}>
            Reset to all
          </button>
          <button type="button" onClick={() => onChange(choices)}>
            Select all individually
          </button>
        </div>
        <div className="dimension-options" role="group" aria-label={label}>
          {choices
            .filter((code) => code.toLowerCase().includes(search.toLowerCase()))
            .map((code) => (
              <label key={code}>
                <input
                  type="checkbox"
                  checked={selected.includes(code)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked ? [...selected, code] : selected.filter((v) => v !== code),
                    )
                  }
                />
                {code}
              </label>
            ))}
        </div>
        <p>Selections apply to comparison charts. KPI cards retain the current data scope.</p>
      </div>
    </details>
  )
}

// Preserve unrelated aggregate grains: a monthly overall row cannot be split by carrier.
export function selectDimensions(data: Dataset, dimension: string, selected: string[]): Dataset {
  if (!selected.length) return data
  const allows = (row: Row) => {
    const key =
      dimension in row
        ? dimension
        : dimension !== 'carrier' && 'code' in row
          ? 'code'
          : dimension === 'origin' && 'dest' in row
            ? 'dest'
            : null
    return !key || selected.includes(String(row[key])) || row[key] === '.'
  }
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value))
      return value.filter((v) => !v || typeof v !== 'object' || allows(v as Row)).map(visit)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v)]))
    return value
  }
  const comparison = visit(data.comparison) as Row[]
  const share =
    dimension === 'carrier' && data.comparison?.some((r) => typeof r.carrier === 'string')
      ? comparison
      : (visit(data.share) as Row[])
  return {
    ...data,
    series: visit(data.series) as Row[],
    share,
    comparison: visit(data.comparison) as Row[],
    yearly: visit(data.yearly) as Row[],
    rankings: visit(data.rankings) as Record<string, Row[]>,
    profile: visit(data.profile) as Row,
    map_edges: visit(data.map_edges) as Row[],
    map_nodes: visit(data.map_nodes) as Row[],
  }
}
