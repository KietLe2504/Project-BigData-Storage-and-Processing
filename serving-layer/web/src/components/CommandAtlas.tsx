import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen } from '@phosphor-icons/react'
import atlas from '../command-atlas.json'
import { Sheet } from './ui/dialog'
import { Button } from './ui/button'
const extension = new Set([
  'H08',
  'H22',
  'H28',
  'H29',
  'H35',
  'H37',
  'H38',
  'H39',
  'H40',
  'H41',
  'H42',
  'H43',
  'S15',
  'S27',
  'S28',
])
const newSource = new Set(['H50', 'S30', 'S31', 'S32'])
function target(id: string) {
  const n = Number(id.slice(1))
  if (id.startsWith('S'))
    return (
      '/streaming?tab=' +
      (n <= 8 ? 'pulse' : n <= 15 ? 'airports' : n <= 19 ? 'rank' : n <= 23 ? 'network' : 'quality')
    )
  return n <= 8
    ? '/overview'
    : n <= 16
      ? '/airlines'
      : n <= 24
        ? '/airports'
        : n <= 30
          ? '/routes'
          : n <= 43
            ? '/distributions'
            : '/status'
}
export function CommandAtlas({ collapsed = false }: { collapsed?: boolean }) {
  const [q, setQ] = useState(''),
    [branch, setBranch] = useState('all'),
    [open, setOpen] = useState(false)
  const rows = atlas.filter(
    (r) =>
      (branch === 'all' || r.id.startsWith(branch)) &&
      (r.id + ' ' + r.title).toLocaleLowerCase('en-US').includes(q.toLocaleLowerCase('en-US')),
  )
  return (
    <Sheet
      title="82 items · Command Center v2"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className="nav-link" title="PDF Reference">
          <BookOpen size={19} aria-hidden />
          {!collapsed && 'PDF Reference'}
        </button>
      }
    >
      <p>
        From PDF revision 02: A has a data view for runtime inspection; B needs additional
        aggregates/APIs; C needs new sources or telemetry. An A label does not guarantee data for
        every filter combination.
      </p>
      <div className="field">
        <label htmlFor="atlas-search">Search ID or content</label>
        <input id="atlas-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="command-switch" role="group" aria-label="Filter chart atlas">
        {[
          ['all', 'All'],
          ['H', 'Historical'],
          ['S', 'Streaming'],
        ].map(([key, label]) => (
          <Button key={key} size="sm" aria-pressed={branch === key} onClick={() => setBranch(key)}>
            {label}
          </Button>
        ))}
      </div>
      <p className="compact-note">
        {rows.length} / 82 items · secondary charts are in Explore or expandable panels.
      </p>
      <ol className="atlas-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="source-tag">{r.id}</span>
            <div>
              <b>{r.title}</b>
              <small>
                {newSource.has(r.id)
                  ? 'C · New data/sink required'
                  : extension.has(r.id)
                    ? 'B · Additional rollup or API required'
                    : 'A · View available; check coverage'}
              </small>
              <Link onClick={() => setOpen(false)} to={target(r.id)}>
                {newSource.has(r.id) || extension.has(r.id)
                  ? 'View related data group'
                  : 'Open chart group'}{' '}
                →
              </Link>
            </div>
          </li>
        ))}
      </ol>
      <p className="compact-note">
        Source: AERO_Dashboard_Visualization_UI_UX_Command_Center_v2 (1).pdf, Nov 30, 2026. Charts
        without supporting data are not fabricated.
      </p>
    </Sheet>
  )
}
