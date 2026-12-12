import type { Row } from '../data'

/** Histogram counts are exhaustive: unobserved bins inside its measured range have zero samples. */
export function histogramBins(rows: Row[]): { bucket: number; n: number }[] {
  const counts = new Map<number, number>()
  for (const row of rows) {
    const bucket = Number(row.bucket),
      n = Number(row.n)
    if (!Number.isFinite(bucket) || !Number.isFinite(n)) continue
    counts.set(bucket, (counts.get(bucket) || 0) + n)
  }
  const buckets = [...counts.keys()]
  if (!buckets.length) return []
  const first = Math.min(...buckets),
    last = Math.max(...buckets)
  // Preserve equal 5-minute spacing, including empty tail bins.
  return Array.from({ length: Math.floor((last - first) / 5) + 1 }, (_, i) => {
    const bucket = first + i * 5
    return { bucket, n: counts.get(bucket) || 0 }
  })
}
