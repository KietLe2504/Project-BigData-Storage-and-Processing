import { test, expect } from '@playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
const evidence = path.resolve('../evidence/streaming_advanced')
mkdirSync(evidence, { recursive: true })
const views = [
  ['geography', 'State → Airport → Airline Sunburst', 1],
  ['compare', 'Airline Performance Radar', 2],
  ['network', 'Chord — Airport Traffic Connections', 2],
  ['quality', 'Delay Sample Coverage Waterfall', 4],
  ['catalog', 'PDF Charts in Streaming', 0],
] as const
for (const [view, heading, charts] of views) {
  test('Streaming PDF · ' + view, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/streaming?tab=advanced&stream_advanced=' + view)
    await expect(
      page.getByRole('tab', { name: 'Advanced Analytics', exact: true }),
    ).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await expect(page.getByTestId('aero-chart')).toHaveCount(charts)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.waitForTimeout(700)
    expect(errors).toEqual([])
    await page.screenshot({ path: path.join(evidence, view + '-desktop.png'), fullPage: true })
  })
}

test('retained real observations expose exact distribution and do not call provider', async ({
  page,
}) => {
  const upstream: string[] = [],
    errors: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('aviationstack.com')) upstream.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/streaming?tab=delay')
  await expect(
    page.getByRole('heading', { name: 'Histogram departure delay', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Box Plot departure delay', exact: true }),
  ).toBeVisible()
  await expect(page.getByTestId('aero-chart')).toHaveCount(6)
  const box = page
    .locator('.chart-panel')
    .filter({ has: page.getByRole('heading', { name: 'Box Plot departure delay', exact: true }) })
  await box.locator('summary').click()
  await expect(box.locator('tbody')).toContainText('Median')
  await page.screenshot({ path: path.join(evidence, 'delay-real-default.png'), fullPage: true })
  await page.getByLabel('Box Plot & Violin groups', { exact: true }).selectOption('carrier')
  await expect(page).toHaveURL(/stream_distribution_group=carrier/)
  await page.reload()
  await expect(page.getByLabel('Box Plot & Violin groups', { exact: true })).toHaveValue('carrier')
  expect(upstream).toEqual([])
  expect(errors).toEqual([])
  await page.screenshot({ path: path.join(evidence, 'delay-real-carriers.png'), fullPage: true })
})

for (const size of [
  { width: 375, height: 812 },
  { width: 844, height: 390 },
]) {
  test('Streaming PDF responsive ' + size.width, async ({ page }) => {
    await page.setViewportSize(size)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const view of ['compare', 'quality', 'catalog', 'geography']) {
      await page.goto('/streaming?tab=advanced&stream_advanced=' + view)
      await expect(
        page.getByRole('heading', { name: 'Advanced Observation Analytics', exact: true }),
      ).toBeVisible()
      await page.waitForTimeout(450)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy()
      await page.screenshot({
        path: path.join(evidence, view + '-' + size.width + '.png'),
        fullPage: true,
      })
    }
  })
}

test('few observations remain explicit instead of invented statistical distributions', async ({
  page,
}) => {
  const load = (name: string) =>
    JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
  const body = load('stream-v1')
  body.data.profile = {
    distribution: {
      complete: true,
      available_groups: 1,
      expected_groups: 1,
      statistics: [{ group: 'Overall', n: 2, min: 0, q1: 5, median: 10, q3: 15, max: 20 }],
      bins: [
        { bucket: 0, n: 1, group: 'Overall' },
        { bucket: 20, n: 1, group: 'Overall' },
      ],
      below_range: 0,
      above_range: 0,
    },
    carrier_distribution: { statistics: [], bins: [] },
    carrier_timeline: [],
  }
  await page.route('**/api/v1/metadata', (route) => route.fulfill({ json: load('metadata') }))
  await page.route('**/api/v1/streaming/windows*', (route) => route.fulfill({ json: body }))
  await page.goto('/streaming?source=simulated&pipeline=web-browser-fixture&tab=delay')
  await expect(page.getByText(/No group has 20 valid delay samples/)).toBeVisible()
  await expect(page.getByText(/Requires at least 20 valid samples per group/)).toBeVisible()
  await page.getByRole('tab', { name: 'Airlines', exact: true }).click()
  await expect(page.getByText(/Requires at least two consecutive windows/)).toBeVisible()
})

test('budget gauge never borrows telemetry from a different source or pipeline', async ({
  page,
}) => {
  const load = (name: string) =>
    JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
  const body = load('stream-v1')
  body.data.totals.delay_coverage_rate = 0.8
  body.data.ingestion = {
    source: 'aviationstack',
    pipeline: 'real-pipeline',
    state: 'waiting',
    requests_used: 1,
    session_request_budget: 60,
  }
  await page.route('**/api/v1/metadata', (route) => route.fulfill({ json: load('metadata') }))
  await page.route('**/api/v1/streaming/windows*', (route) => route.fulfill({ json: body }))
  await page.goto(
    '/streaming?source=simulated&pipeline=web-browser-fixture&tab=advanced&stream_advanced=quality',
  )
  await expect(
    page.getByText('No M3 budget telemetry matches the selected source/pipeline.', {
      exact: true,
    }),
  ).toBeVisible()
  const gauge = page.locator('.chart-panel').filter({
    has: page.getByRole('heading', { name: 'Project Request Budget Gauge', exact: true }),
  })
  await expect(gauge.getByTestId('aero-chart')).toHaveCount(0)
})
