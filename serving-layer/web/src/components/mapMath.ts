import type { Row } from '../data'

// Recompute weights after a local state/route filter, never reuse totals of hidden edges.
export function nodesForEdges(nodes: Row[], edges: Row[]): Row[] {
  const weights = new Map<string, number>()
  for (const edge of edges) {
    for (const side of ['origin', 'dest']) {
      const code = String(edge[side])
      weights.set(code, (weights.get(code) || 0) + Number(edge.flights))
    }
  }
  return nodes
    .filter((node) => weights.has(String(node.code)))
    .map((node) => ({ ...node, movements: weights.get(String(node.code))! }))
}

export type HexCell = { lon: number; lat: number; movements: number; airports: string[] }
// Pointy-top equal-size hexagons in Web Mercator; weights are endpoint movements.
export function hexBins(nodes: Row[], radius = 85000): HexCell[] {
  const bins = new Map<string, HexCell>(),
    R = 6378137
  for (const n of nodes) {
    const lon = Number(n.lon),
      lat = Math.max(-80, Math.min(80, Number(n.lat)))
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const x = (R * lon * Math.PI) / 180,
      y = R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    const q = ((Math.sqrt(3) / 3) * x - y / 3) / radius,
      r = (2 * y) / (3 * radius),
      s = -q - r
    let a = Math.round(q),
      b = Math.round(r)
    const c = Math.round(s)
    const da = Math.abs(a - q),
      db = Math.abs(b - r),
      dc = Math.abs(c - s)
    if (da > db && da > dc) a = -b - c
    else if (db > dc) b = -a - c
    const key = `${a},${b}`
    const cx = radius * Math.sqrt(3) * (a + b / 2),
      cy = radius * 1.5 * b
    const cell = bins.get(key) || {
      lon: ((cx / R) * 180) / Math.PI,
      lat: ((2 * Math.atan(Math.exp(cy / R)) - Math.PI / 2) * 180) / Math.PI,
      movements: 0,
      airports: [],
    }
    cell.movements += Number(n.movements) || 0
    cell.airports.push(String(n.code))
    bins.set(key, cell)
  }
  return [...bins.values()]
}

export function stateColor(code: string, opacity = 140): [number, number, number, number] {
  const hash = [...code].reduce((v, c) => v * 31 + c.charCodeAt(0), 0)
  const h = (hash * 137.508) % 360,
    s = 0.44,
    l = 0.47
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2
  const rgb =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x]
  return [...rgb.map((v) => Math.round((v + m) * 255)), opacity] as [number, number, number, number]
}
