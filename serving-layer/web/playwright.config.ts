import { defineConfig } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
// Keep browser temp profiles in this project; managed Windows Temp can deny access.
const temp = path.resolve('../logs/playwright-tmp')
mkdirSync(temp, { recursive: true })
process.env.TEMP = temp
process.env.TMP = temp
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  expect: { timeout: 20000 },
  reporter: [['list'], ['json', { outputFile: 'playwright-report/results.json' }]],
  use: {
    baseURL: process.env.AERO_WEB_URL || 'http://localhost:3000',
    viewport: { width: 1536, height: 1080 },
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
})
