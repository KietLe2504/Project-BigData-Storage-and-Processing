// Capture the real local dashboard; does not call the source provider.
import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
const output = path.resolve('../evidence/background_streaming')
const temp = path.resolve('../logs/playwright-tmp')
await mkdir(output, { recursive: true })
await mkdir(temp, { recursive: true })
process.env.TEMP = temp
process.env.TMP = temp
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1536, height: 1080 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(
    'http://localhost:3000/streaming?source=aviationstack&pipeline=m4-flight-snapshots-1m-v1&tab=quality',
  )
  await page.locator('.ingestion-info').waitFor()
  await page.locator('.signal-strip .status-dot.active').waitFor()
  const info = (
    await (await page.request.get('http://localhost:3000/api/v1/streaming/status')).json()
  ).data.ingestion
  const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
  const counter =
    number.format(info.requests_used) + ' / ' + number.format(info.session_request_budget)
  const body = await page.locator('.ingestion-info').innerText()
  if (!body.includes(counter)) throw new Error('Unexpected project request counter in real UI')
  await page.screenshot({ path: path.join(output, 'live-quality.png'), fullPage: true })
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByTestId('aero-chart').first().waitFor()
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(output, 'live-pulse.png'), fullPage: true })
  if (errors.length) throw new Error(errors.join('; '))
  console.log(
    JSON.stringify({
      passed: true,
      project_requests: counter,
      screenshots: ['live-quality.png', 'live-pulse.png'],
      javascript_errors: 0,
    }),
  )
} finally {
  await browser.close()
}
