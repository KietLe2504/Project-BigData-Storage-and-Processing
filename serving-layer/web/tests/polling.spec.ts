// Test-only simulated responses generated from a disposable MongoDB test database.
// These tests never seed or write the serving database; screenshots are not live evidence.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
const fixture = (name: string) =>
  readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8')
test('polling replaces a revised window, keeps filters, pauses and retains stale data', async ({
  page,
}) => {
  let calls = 0,
    fail = false
  await page.route('**/api/v1/metadata', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: fixture('metadata') }),
  )
  await page.route('**/api/v1/streaming/windows*', (route) => {
    calls++
    return route.fulfill({
      status: fail ? 503 : 200,
      contentType: 'application/json',
      body: fail
        ? JSON.stringify({ detail: 'TEST ONLY: unavailable' })
        : fixture(calls === 1 ? 'stream-v1' : 'stream-v2'),
    })
  })
  await page.goto('/streaming?source=simulated&pipeline=web-browser-fixture&hours=0')
  await expect(page.getByTestId('kpi-flights')).toHaveText('10')
  await expect(page.getByTestId('kpi-flights')).toHaveText('11', { timeout: 20000 })
  await expect(page).toHaveURL(/source=simulated/)
  await expect(page.locator('.data-panel tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Pause refresh', exact: true }).click()
  const pausedCalls = calls
  await page.waitForTimeout(11000)
  expect(calls).toBe(pausedCalls)
  fail = true
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('kpi-flights')).toHaveText('11')
  await expect(page.locator('.data-panel tbody tr')).toHaveCount(1)
})

test('a pipeline published after page load is discovered without a reload', async ({ page }) => {
  let calls = 0
  const metadata = JSON.parse(fixture('metadata'))
  await page.route('**/api/v1/metadata', (route) => {
    calls++
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        calls === 1 ? { ...metadata, data: { ...metadata.data, catalog: [] } } : metadata,
      ),
    })
  })
  await page.route('**/api/v1/streaming/windows*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: fixture('stream-v1') }),
  )
  await page.goto('/streaming?source=simulated')
  await expect(page.getByText(/No streaming pipeline is available in MongoDB/)).toBeVisible()
  await expect(page.getByTestId('kpi-flights')).toHaveText('10', { timeout: 25000 })
  expect(calls).toBeGreaterThanOrEqual(2)
})
