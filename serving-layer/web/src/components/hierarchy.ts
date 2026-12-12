import type { Row } from '../data'

export type TreeNode = { name: string; value?: number; children?: TreeNode[] }
export function hierarchy(rows: Row[]): TreeNode[] {
  const groups = new Map<string, Map<string, Row[]>>()
  for (const row of rows) {
    const state = String(row.state),
      airport = String(row.origin)
    if (!groups.has(state)) groups.set(state, new Map())
    const g = groups.get(state)!
    g.set(airport, [...(g.get(airport) || []), row])
  }
  const airports = [...groups].map(([state, items]) => ({
    name: state,
    children: [...items].map(([airport, items]) => ({
      name: airport,
      children: top(
        items.map((r) => ({ name: String(r.carrier), value: Number(r.flights) })),
        4,
      ),
    })),
  }))
  function top(nodes: TreeNode[], n: number): TreeNode[] {
    const value = (x: TreeNode): number =>
      x.value ?? (x.children || []).reduce((s, c) => s + value(c), 0)
    const sorted = [...nodes].sort((a, b) => value(b) - value(a))
    return sorted.length > n
      ? [
          ...sorted.slice(0, n),
          { name: 'Other groups', value: sorted.slice(n).reduce((s, c) => s + value(c), 0) },
        ]
      : sorted
  }
  // Limits preserve total traffic through explicit remainder nodes at each level.
  return top(
    airports.map((s) => ({ ...s, children: top(s.children, 5) })),
    8,
  )
}
