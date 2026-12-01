// Intercepted test responses only; never write these states into the serving DB.
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
for (const [state, reason, label] of [
  ['paused', 'disabled', 'Automatic collection paused'],
  ['paused', 'm4_unavailable', 'Waiting for M4 readiness'],
  ['quota_wait', 'monthly_budget', 'Monthly request limit reached · waiting'],
  ['blocked', 'provider_error', 'Collection needs configuration / API review'],
]) {
  test('background state · ' + reason, async ({ page }) => {
    const metadata = fixture('metadata'),
      body = fixture('stream-v1')
    body.data.ingestion = {
      source: 'simulated',
      pipeline: 'web-browser-fixture',
      state,
      pause_reason: reason,
      runtime_mode: 'daemon',
      overdue: false,
      budget_scope: 'project_month_utc',
      budget_period: '2026-11',
      requests_used: 60,
      session_request_budget: 60,
      interval_seconds: 43200,
      has_error: state === 'blocked',
    }
    await page.route('**/api/v1/metadata', (route) => route.fulfill({ json: metadata }))
    await page.route('**/api/v1/streaming/windows*', (route) => route.fulfill({ json: body }))
    await page.goto('/streaming?source=simulated&pipeline=web-browser-fixture&hours=0&tab=quality')
    await expect(page.locator('.signal-strip [role=status]')).toHaveText(label)
    await expect(page.locator('.signal-strip .status-dot')).not.toHaveClass(/active/)
    await expect(page.getByText('Project requests · month 2026-11', { exact: true })).toBeVisible()
    await expect(page.getByTestId('kpi-flights')).toHaveText('10')
  })
}
