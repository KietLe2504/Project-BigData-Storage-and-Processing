import { CaretLeft, CaretRight, DownloadSimple, SortAscending } from '@phosphor-icons/react'
import { Button } from './ui/button'
import { fmt, LABELS, type Row, type Meta } from '../data'
export type Update = (values: Record<string, string | number | undefined>) => void
export function DataTable({
  rows,
  meta,
  params,
  update,
  exportUrl,
  columns,
}: {
  rows: Row[]
  meta: Meta
  params: URLSearchParams
  update: Update
  exportUrl: string
  columns?: string[]
}) {
  const priority = [
    'period',
    'year',
    'month',
    'day',
    'dep_hour',
    'carrier',
    'origin',
    'dest',
    'flights',
    'otp_operated',
    'delay15_rate',
    'cancel_rate',
    'avg_arr_delay_net',
    'reliability_score',
  ]
  const fields =
    columns?.filter((k) => rows.some((r) => k in r)) ||
    [
      ...priority.filter((k) => rows.some((r) => k in r)),
      ...Object.keys(rows[0] || {}).filter(
        (k) => !priority.includes(k) && !['dimensions', 'options'].includes(k),
      ),
    ].slice(0, 14)
  const page = meta.page || 1,
    size = meta.page_size || 50,
    count = meta.count || 0
  return (
    <section className="panel data-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">DATA EXPLORER</p>
          <h2>Data within the selected scope</h2>
          <p className="muted">
            {fmt(count)} matching rows{meta.truncated ? ' · Results limited' : ''}
          </p>
        </div>
        <Button asChild size="sm">
          <a href={exportUrl} download>
            <DownloadSimple />
            Export CSV
          </a>
        </Button>
      </div>
      <div className="table-controls">
        <label className="search-field">
          Search table
          <input
            type="search"
            placeholder="Code, name or value…"
            value={params.get('q') || ''}
            onChange={(e) => update({ q: e.target.value })}
          />
        </label>
        <label>
          Rows
          <select
            aria-label="Rows per page"
            value={size}
            onChange={(e) => update({ page_size: e.target.value })}
          >
            {[25, 50, 100, 250].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-scroll" tabIndex={0} aria-label="Scrollable data table">
        <table>
          <thead>
            <tr>
              {fields.map((k) => (
                <th key={k}>
                  <button
                    className="sort-button"
                    onClick={() =>
                      update({
                        sort: k,
                        order:
                          params.get('sort') === k && params.get('order') !== 'asc'
                            ? 'asc'
                            : 'desc',
                      })
                    }
                  >
                    {LABELS[k] || k}
                    <SortAscending size={14} aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {fields.map((k) => (
                  <td key={k}>
                    {typeof row[k] === 'object' && row[k] !== null
                      ? JSON.stringify(row[k])
                      : fmt(row[k], k)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="empty">No matching rows. Try adjusting the filters.</p>}
      </div>
      <footer className="pagination">
        <span>
          Page {page} / {Math.max(1, Math.ceil(count / size))}
        </span>
        <div>
          <Button
            size="sm"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => update({ page: page - 1 })}
          >
            <CaretLeft />
          </Button>
          <Button
            size="sm"
            aria-label="Next page"
            disabled={page * size >= count}
            onClick={() => update({ page: page + 1 })}
          >
            <CaretRight />
          </Button>
        </div>
      </footer>
      <p className="muted table-note">
        CSV includes matching rows within the query limit, not just the current page. CSV rates
        remain 0–1; the table displays percentages.
      </p>
    </section>
  )
}
