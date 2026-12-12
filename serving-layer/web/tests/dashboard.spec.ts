import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
const evidence = path.resolve('../evidence/web_migration')
mkdirSync(evidence, { recursive: true })
const pages = [
  ['overview', 'Air Traffic Overview'],
  ['time', 'Flight Activity over Time'],
  ['airlines', 'Airline Performance'],
  ['airports', 'Airport Insights'],
  ['routes', 'Air Route Network'],
  ['directory', 'Airline & Airport Directory'],
  ['distributions', 'Understanding Delays'],
  ['streaming', 'Flight Monitor'],
  ['status', 'Data & Operations'],
]
for (const [route, title] of pages) {
  test('real MongoDB · ' + route, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/' + route)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.locator('.data-panel tbody tr').first()).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    if (['overview', 'streaming', 'airlines', 'airports'].includes(route))
      await expect(page.getByTestId('kpi-flights')).not.toHaveText('—')
    await page.waitForTimeout(700)
    expect(errors).toEqual([])
    await page.screenshot({ path: path.join(evidence, route + '-desktop.png'), fullPage: false })
  })
}
test('filters, URL reload, reset, search, CSV and pagination', async ({ page, request }) => {
  await page.goto('/overview?years=2022&months=1')
  const expected = await (
    await request.get('/api/v1/historical/overview?years=2022&months=1')
  ).json()
  const value = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
    expected.data.totals.flights,
  )
  await expect(page.getByTestId('kpi-flights')).toHaveText(value)
  await page.reload()
  await expect(page.getByTestId('kpi-flights')).toHaveText(value)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export CSV' }).click()
  expect((await download).suggestedFilename()).toBe('aero_overview.csv')
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(page).toHaveURL('/overview')
  await expect(page.getByTestId('kpi-flights')).toHaveText('29,328,846')
  await page.getByRole('button', { name: 'Next page', exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.getByText('Page 2 / 2', { exact: true })).toBeVisible()
  await page.getByRole('searchbox').fill('NO_MATCH_FOR_TEST')
  await expect(page.getByText('No matching rows. Try adjusting the filters.')).toBeVisible()
})
test('time grains, ranking tabs/year control, box grain', async ({ page }) => {
  await page.goto('/time')
  await page.getByLabel('Time view', { exact: true }).selectOption('hourly')
  await expect(page.getByRole('heading', { name: '24-Hour Delay Clock' })).toBeVisible()
  await page.getByLabel('Time view', { exact: true }).selectOption('calendar')
  await expect(page.getByRole('heading', { name: 'Calendar Heatmap' })).toBeVisible()
  await page.goto('/airlines')
  await page.getByRole('tab', { name: 'Trends by Year' }).click()
  await expect(page.getByLabel('Selected year')).toBeVisible()
  await page.getByLabel('Selected year').selectOption('2023')
  await expect(page.getByRole('heading', { name: 'Performance by Year · 2023' })).toBeVisible()
  await page.goto('/distributions')
  await page.getByLabel('M2 aggregation level').selectOption('year_carrier')
  await expect(page).toHaveURL(/grain=year_carrier/)
  await expect(page.locator('.data-panel tbody tr').first()).toBeVisible()
})
test('directory profile, airport pair and directional controls', async ({ page }) => {
  await page.goto('/directory?kind=airports&code=JFK')
  await expect(page.getByRole('heading', { name: /John F/ })).toBeVisible()
  await page.getByLabel('Connected airport', { exact: true }).selectOption('LAX')
  await expect(page.getByRole('heading', { name: 'JFK ↔ LAX' })).toBeVisible()
  await page.getByLabel('Direction').selectOption('outbound')
  await expect(page).toHaveURL(/direction=outbound/)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
test('stream source, scope, old window, pause and status drawer', async ({ page }) => {
  const first = page.waitForResponse(
    (response) => response.url().includes('/api/v1/streaming/windows') && response.ok(),
  )
  await page.goto('/streaming')
  const body = await (await first).json()
  const expected = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
    body.data.totals.flights,
  )
  await expect(page.getByTestId('kpi-flights')).toHaveText(expected)
  await expect(page.locator('.signal-strip')).toContainText('AviationStack')
  await page.getByRole('button', { name: 'Pause refresh', exact: true }).click()
  await expect(page).toHaveURL(/paused=1/)
  await page.getByLabel('Follow latest window').click()
  await expect(page.getByLabel('Follow latest window')).not.toBeChecked()
  await expect(page.getByLabel('Window details · UTC')).toBeVisible()
  const old = await page
    .getByLabel('Window details · UTC')
    .locator('option')
    .last()
    .getAttribute('value')
  await page.getByLabel('Window details · UTC').selectOption(old!)
  await expect(page).toHaveURL(/window=/)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page.getByRole('dialog').getByText('M3 Collection Status', { exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByLabel('Aggregation level', { exact: true }).selectOption('carrier')
  await expect(page).toHaveURL(/scope=carrier/)
  await expect(page.getByLabel('Airlines', { exact: true })).toBeVisible()
})
test('background failure retains previous KPI and filter', async ({ page }) => {
  await page.goto('/overview?years=2022')
  await expect(page.getByTestId('kpi-flights')).not.toHaveText('—')
  const old = await page.getByTestId('kpi-flights').innerText()
  await page.route('**/api/v1/historical/overview*', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ detail: 'TEST ONLY: backend unavailable' }),
    }),
  )
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('kpi-flights')).toHaveText(old)
  await expect(page).toHaveURL(/years=2022/)
})
for (const viewport of [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
])
  test(`responsive ${viewport.width}×${viewport.height}, keyboard and reduced motion`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const route of ['overview', 'streaming']) {
      await page.goto('/' + route)
      await expect(page.getByTestId('kpi-flights')).not.toHaveText('—')
      await page.waitForTimeout(500)
      expect(
        await page
          .locator('.kpi-card strong')
          .evaluateAll((nodes) => nodes.some((node) => node.scrollWidth > node.clientWidth)),
      ).toBe(false)
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      )
      await page.screenshot({
        path: path.join(evidence, route + `-${viewport.width}x${viewport.height}.png`),
        fullPage: false,
      })
    }
    await page.getByRole('button', { name: 'Open menu', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeFocused()
  })
test('sidebar collapse, keyboard chart controls, SPA direct navigation', async ({ page }) => {
  await page.goto('/overview')
  await expect(page.locator('.data-panel tbody tr').first()).toBeVisible()
  await page.getByRole('button', { name: 'Collapse menu' }).click()
  await expect(page.locator('.app-shell')).toHaveClass(/nav-collapsed/)
  await page.getByRole('button', { name: 'Zoom in Monthly Traffic Pulse', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Reset Monthly Traffic Pulse', exact: true }).click()
  await page.goto('/routes?years=2022&origin=JFK')
  await expect(page.getByTestId('route-map')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Air Route Network', exact: true })).toBeVisible()
})
