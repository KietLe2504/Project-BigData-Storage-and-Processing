import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const evidence = path.resolve('../evidence/streaming_explorer')
mkdirSync(evidence, { recursive: true })
const views = [
  ['pulse', 'Overview', 'Traffic Pulse & Performance', 4],
  ['time', 'Time & Seasonality', 'Mean Traffic by UTC Hour', 4],
  ['rank', 'Airlines', 'Airline Performance', 4],
  ['airports', 'Departure Airports', 'Airport Traffic & Performance', 3],
  ['network', 'Routes', 'Observed Flight Flows', 3],
  ['delay', 'Delay Distribution', 'Delay Breakdown across Windows', 3],
  ['quality', 'Data Quality', 'Source & Observation Quality', 2],
] as const

for (const [tab, label, heading, charts] of views) {
  test('Streaming explorer · ' + tab, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/streaming?tab=' + tab)
    await expect(page.getByRole('tab', { name: label, exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    if (tab === 'rank' || tab === 'delay')
      expect(await page.getByTestId('aero-chart').count()).toBeGreaterThanOrEqual(charts)
    else await expect(page.getByTestId('aero-chart')).toHaveCount(charts)
    await expect(page.getByTestId('kpi-flights')).not.toHaveText('—')
    await page.waitForTimeout(650)
    expect(errors).toEqual([])
    await page.screenshot({ path: path.join(evidence, tab + '-desktop.png'), fullPage: true })
  })
}

test('Streaming chart controls persist, keep server filters clean and expose data', async ({
  page,
}) => {
  const requested: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/streaming/windows')) requested.push(req.url())
  })
  await page.goto('/streaming')
  await page.getByLabel('Traffic pulse chart', { exact: true }).selectOption('bar')
  await expect(page).toHaveURL(/stream_chart=bar/)
  await page.getByRole('tab', { name: 'Airlines', exact: true }).click()
  await page.getByLabel('Streaming ranking metric', { exact: true }).selectOption('delay15_rate')
  await page.reload()
  await expect(page.getByLabel('Streaming ranking metric', { exact: true })).toHaveValue(
    'delay15_rate',
  )
  const alternative = page.locator('.chart-panel').first().locator('details')
  await alternative.locator('summary').click()
  await expect(alternative.locator('tbody tr').first()).toContainText('Delay ≥15 min')
  await page.getByRole('tab', { name: 'Departure Airports', exact: true }).click()
  await page.getByLabel('Airport direction', { exact: true }).selectOption('dest')
  await expect(
    page.getByRole('heading', { name: 'Ranking destination airport', exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/stream_airport=dest/)
  expect(requested.length).toBeGreaterThan(0)
  expect(
    requested.every((url) => !/stream_metric|stream_chart|stream_airport/.test(url)),
  ).toBeTruthy()
})

for (const size of [
  { width: 375, height: 812 },
  { width: 844, height: 390 },
]) {
  test(`Streaming explorer responsive ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const tab of ['rank', 'time', 'network']) {
      await page.goto('/streaming?tab=' + tab)
      await expect(page.getByTestId('aero-chart').first()).toBeVisible()
      await page.waitForTimeout(400)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy()
      await page.screenshot({
        path: path.join(evidence, `${tab}-${size.width}.png`),
        fullPage: true,
      })
    }
  })
}

test('unknown delay data stays unknown in new charts', async ({ page }) => {
  const load = (name: string) =>
    JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
  const stream = load('stream-v1')
  stream.data.totals = {
    flights: 10,
    dep_n: null,
    on_time: null,
    delayed15: null,
    delayed60: null,
    delay_coverage_rate: null,
  }
  stream.data.series = [{ period: stream.meta.window_start, ...stream.data.totals }]
  await page.route('**/api/v1/metadata', (route) => route.fulfill({ json: load('metadata') }))
  await page.route('**/api/v1/streaming/windows*', (route) => route.fulfill({ json: stream }))
  await page.goto('/streaming?source=simulated&pipeline=web-browser-fixture&tab=delay')
  await expect(page.getByTestId('kpi-otp_departure')).toHaveText('—')
  await expect(page.getByTestId('aero-chart')).toHaveCount(0)
  await expect(page.locator('.stream-empty')).toHaveCount(6)
  await expect(page.getByText(/box plot, median/)).toBeVisible()
})
