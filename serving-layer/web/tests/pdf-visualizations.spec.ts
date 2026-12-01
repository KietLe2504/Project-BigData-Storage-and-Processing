import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { hexBins, nodesForEdges, stateColor } from '../src/components/mapMath'
import { hierarchy } from '../src/components/hierarchy'
import { histogramBins } from '../src/components/distributionMath'

const evidence = path.resolve('../evidence/pdf_visualizations')
mkdirSync(evidence, { recursive: true })
const views = [
  ['geography', 'Daily Cancellation Calendar', 2],
  ['airlines', 'Airline Traffic over Time', 3],
  ['airports', 'Airport Parallel Coordinates', 3],
  ['network', 'Airport Traffic Connections', 3],
  ['delay', 'Delay Distribution in 5-Minute Bins', 3],
  ['quality', 'Record Changes across ETL Steps', 3],
  ['system', 'HDFS storage used', 6],
  ['catalog', 'Chart Types in the Document', 0],
] as const
for (const [view, title, count] of views) {
  test('PDF visualization · ' + view, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/visualizations?view=' + view)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByTestId('aero-chart')).toHaveCount(count)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.waitForTimeout(650)
    expect(errors).toEqual([])
    await page.screenshot({ path: path.join(evidence, view + '-desktop.png'), fullPage: true })
  })
}

test('US state geography and 3D weighted hexagons', async ({ page, request }) => {
  const geo = await (await request.get('/us-states.geojson')).json()
  expect(geo.features).toHaveLength(51)
  expect(
    new Set(geo.features.map((f: { properties: { postal: string } }) => f.properties.postal)).size,
  ).toBe(51)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/streaming?tab=network')
  const state = page.getByLabel('State filter', { exact: true })
  await expect(state.locator('option')).toHaveCount(52)
  await page.getByLabel('Map background', { exact: true }).selectOption('volume')
  await state.selectOption('NY')
  await expect(state).toHaveValue('NY')
  await expect(page.getByTestId('state-legend')).toContainText('endpoint movements')
  await page.getByLabel('Geographic layer', { exact: true }).selectOption('hex')
  await expect(page.getByTestId('state-legend')).toContainText('hexagons')
  await expect(page.getByRole('button', { name: '2D / 3D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.waitForTimeout(1200)
  await expect(page.getByText('WebGL unavailable.', { exact: false })).toHaveCount(0)
  expect(errors).toEqual([])
  await page.screenshot({ path: path.join(evidence, 'states-hexagon.png'), fullPage: true })
})

test('network cross-filter and selected year survive reload', async ({ page }) => {
  await page.goto('/visualizations?view=network&year=2025')
  await page.getByLabel('Airports in the Network', { exact: true }).selectOption('JFK')
  await expect(page).toHaveURL(/airport=JFK/)
  await page.reload()
  await expect(page.getByLabel('Airports in the Network', { exact: true })).toHaveValue('JFK')
  await expect(
    page.getByRole('heading', { name: 'Airport Traffic Connections', exact: true }),
  ).toBeVisible()
  await page.getByLabel('Analysis year', { exact: true }).selectOption('2026')
  await expect(page).toHaveURL(/year=2026/)
  await expect(page.getByText('The selected year has fewer than 12 months', { exact: false })).toBeVisible()
})

test('histogram and snapshot supplements reconcile against published metrics', async ({
  request,
  page,
}) => {
  const body = await (await request.get('/api/v1/visualizations?year=2025')).json()
  expect(body.data.details.artifact_available).toBeTruthy()
  const counts = body.data.profile.histogram
    .filter((r: { var: string }) => r.var === 'arr')
    .reduce((s: number, r: { n: number }) => s + r.n, 0)
  const monthly = await (await request.get('/api/v1/historical/overview?years=2025')).json()
  expect(counts).toBe(monthly.data.totals.arr_n)
  const q = body.data.profile.quality[0],
    r = body.data.profile.raw[0]
  expect(r.raw).toBeGreaterThanOrEqual(r.valid_required)
  expect(r.valid_required).toBeGreaterThanOrEqual(q.clean)
  expect(q.clean).toBe(monthly.data.totals.flights)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/visualizations?view=delay&year=2025')
  await page.getByLabel('Histogram range', { exact: true }).selectOption('full')
  await expect(page).toHaveURL(/range=full/)
  await page.getByLabel('Advanced delay type', { exact: true }).selectOption('dep')
  await expect(page).toHaveURL(/var=dep/)
  await expect(page.getByTestId('aero-chart')).toHaveCount(3)
  await page.waitForTimeout(500)
  expect(errors).toEqual([])
  await page.screenshot({ path: path.join(evidence, 'delay-full-departure.png'), fullPage: true })
})

for (const width of [375, 768])
  test('PDF responsive ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const view of ['geography', 'airports', 'delay', 'system']) {
      await page.goto('/visualizations?view=' + view)
      await expect(page.getByTestId('aero-chart').first()).toBeVisible()
      await page.waitForTimeout(500)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy()
      await page.screenshot({ path: path.join(evidence, `${view}-${width}.png`), fullPage: true })
    }
  })

test('hex bins conserve endpoint weights and state colors are stable', () => {
  const bins = hexBins([
    { code: 'A', lon: -73.78, lat: 40.64, movements: 10 },
    { code: 'B', lon: -73.78, lat: 40.64, movements: 20 },
    { code: 'C', lon: -118.4, lat: 33.9, movements: 7 },
  ])
  expect(bins).toHaveLength(2)
  expect(bins.reduce((s, b) => s + b.movements, 0)).toBe(37)
  expect(bins.find((b) => b.airports.includes('A'))?.airports).toEqual(['A', 'B'])
  const filtered = nodesForEdges(
    [
      { code: 'JFK', movements: 999 },
      { code: 'LAX', movements: 999 },
      { code: 'ORD', movements: 999 },
    ],
    [
      { origin: 'JFK', dest: 'LAX', flights: 11 },
      { origin: 'JFK', dest: 'JFK', flights: 3 },
    ],
  )
  expect(filtered).toEqual([
    { code: 'JFK', movements: 17 },
    { code: 'LAX', movements: 11 },
  ])
  expect(stateColor('NY')).toEqual(stateColor('NY'))
  expect(stateColor('NY')).not.toEqual(stateColor('CA'))
})

test('sunburst remainder nodes conserve every flight', () => {
  const rows = Array.from({ length: 20 }, (_, state) =>
    Array.from({ length: 9 }, (_, airport) =>
      Array.from({ length: 7 }, (_, carrier) => ({
        state: 'S' + state,
        origin: 'A' + state + '-' + airport,
        carrier: 'C' + carrier,
        flights: carrier + 1,
      })),
    ),
  ).flat(2)
  const tree = hierarchy(rows)
  const total = (nodes: ReturnType<typeof hierarchy>): number =>
    nodes.reduce((s, n) => s + (n.value ?? total(n.children || [])), 0)
  expect(total(tree)).toBe(rows.reduce((s, r) => s + r.flights, 0))
  expect(JSON.stringify(tree)).toContain('Other groups')
})

test('source attribution is versioned with local geometry', () => {
  const info = JSON.parse(readFileSync(path.resolve('public/us-states.source.json'), 'utf8'))
  expect(info.features).toBe(51)
  expect(info.license).toBe('Public domain')
})

// Omitting empty bins would visually compress the long tail into a non-uniform time axis.
test('histogram keeps equal delay spacing and conserves sample counts', () => {
  const bins = histogramBins([
    { bucket: -5, n: 2 },
    { bucket: 10, n: 3 },
    { bucket: 10, n: 7 },
  ])
  expect(bins).toEqual([
    { bucket: -5, n: 2 },
    { bucket: 0, n: 0 },
    { bucket: 5, n: 0 },
    { bucket: 10, n: 10 },
  ])
  expect(bins.reduce((s, r) => s + r.n, 0)).toBe(12)
  expect(histogramBins([])).toEqual([])
})
