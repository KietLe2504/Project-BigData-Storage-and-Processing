import { test, expect, type Page } from '@playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
const folder = path.resolve('../evidence/glass_dashboard')
const fixtureFolder = path.resolve('../evidence/command_center')
mkdirSync(folder, { recursive: true })
const fixture = (name: string) =>
  JSON.parse(readFileSync(path.join(fixtureFolder, 'fixtures', name + '.json'), 'utf8'))
async function mock(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url()),
      p = u.pathname.split('/').at(-1)!
    const name =
      p === 'metadata'
        ? 'metadata'
        : p === 'visualizations'
          ? 'visualizations'
          : p === 'windows'
            ? 'stream-' + (u.searchParams.get('scope') || 'all')
            : [
                  'overview',
                  'airlines',
                  'airports',
                  'routes',
                  'distributions',
                  'status',
                  'time',
                ].includes(p)
              ? p
              : 'metadata'
    const body = fixture(name)
    if (u.searchParams.get('empty') === '1') body.data = { rows: [], series: [], totals: {} }
    await route.fulfill({ json: body })
  })
}
test('KPI values fit inside their cards across desktop and mobile widths', async ({ page }) => {
  await mock(page)
  await page.route('**/api/v1/historical/overview**', async (route) => {
    const body = fixture('overview')
    body.data.totals.flights = 29328846
    await route.fulfill({ json: body })
  })
  await page.goto('/overview?years=2025')
  await expect(page.getByTestId('kpi-flights')).toHaveText('29,328,846')
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 768, 1101, 1280, 1536, 1700, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await expect(async () => {
      const overflowing = await page
        .locator('.command-kpis .kpi-card strong')
        .evaluateAll((values) =>
          values.flatMap((value) => {
            const range = document.createRange()
            range.selectNodeContents(value)
            const text = range.getBoundingClientRect()
            const bounds = value.getBoundingClientRect()
            return text.left < bounds.left - 1 || text.right > bounds.right + 1
              ? [value.textContent]
              : []
          }),
        )
      expect(overflowing).toEqual([])
    }).toPass()
  }
  await page.setViewportSize({ width: 1700, height: 1080 })
  await page.locator('.command-kpis').screenshot({ path: path.join(folder, 'kpi-values-fit.png') })
})
for (const pageId of ['overview', 'airlines', 'airports', 'routes', 'distributions', 'status']) {
  test('Command Center · Historical ' + pageId, async ({ page }) => {
    await mock(page)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/' + pageId + '?years=2025')
    await expect(page.locator('.command-stage')).toBeVisible()
    await expect(page.locator('.command-bottom')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Data branches' })).toBeVisible()
    await page.locator('#dataset-table > summary').click()
    await expect(page.locator('.data-panel tbody tr').first()).toBeVisible()
    await page.locator('#dataset-table > summary').click()
    if (!['status', 'distributions'].includes(pageId))
      await expect(page.locator('.command-kpis .kpi-card')).toHaveCount(7)
    if (['overview', 'airports', 'routes'].includes(pageId))
      await expect(page.getByTestId('route-map')).toBeVisible()
    await page.waitForTimeout(500)
    expect(errors).toEqual([])
    await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
    await page.screenshot({ path: path.join(folder, pageId + '-desktop.png'), fullPage: false })
  })
}
for (const [tab, scope] of [
  ['pulse', 'all'],
  ['airports', 'origin'],
  ['rank', 'carrier'],
  ['network', 'origin_dest'],
  ['quality', 'all'],
]) {
  test('Command Center · Streaming ' + tab, async ({ page }) => {
    await mock(page)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(
      `/streaming?source=simulated&pipeline=command-browser-fixture&hours=0&scope=${scope}&tab=${tab}`,
    )
    await expect(page.locator('.command-kpis .kpi-card')).toHaveCount(6)
    await expect(page.locator('.signal-strip')).toContainText('SIMULATED')
    await page.locator('#dataset-table > summary').click()
    await expect(page.locator('.data-panel tbody tr').first()).toBeVisible()
    await page.locator('#dataset-table > summary').click()
    await page.waitForTimeout(500)
    expect(errors).toEqual([])
    await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
    await page.screenshot({
      path: path.join(folder, 'stream-' + tab + '-desktop.png'),
      fullPage: false,
    })
  })
}
test('Branch navigation, filters, query state, expand, ESC and table alternatives', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/overview?years=2025')
  await expect(page.getByTestId('kpi-flights')).not.toHaveText('—')
  await page.getByRole('button', { name: 'Filters', exact: true }).last().click()
  await expect(page.locator('#workspace-filters')).toBeVisible()
  await page.getByRole('link', { name: 'Airlines', exact: true }).click()
  await expect(page).toHaveURL(/airlines\?years=2025/)
  await expect(page.locator('.command-stage')).toBeVisible()
  await page.getByRole('button', { name: 'Expand Airline Share', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Airline Share', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Information Airline Share', exact: true }).click()
  await expect(page.getByRole('dialog').locator('tbody tr').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Streaming', exact: true }).click()
  await expect(page.locator('.branch-active')).toHaveText('Streaming')
})
test('Origin destination switch uses correct scope and preserves source/window range', async ({
  page,
}) => {
  await mock(page)
  await page.goto(
    '/streaming?source=simulated&pipeline=command-browser-fixture&hours=0&tab=airports&scope=origin',
  )
  await expect(
    page.getByRole('button', { name: 'Destination · arrivals', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Destination · arrivals', exact: true }).click()
  await expect(page).toHaveURL(/scope=dest/)
  await expect(page).toHaveURL(/stream_airport=dest/)
  await expect(page.locator('.command-switch')).toContainText('Delay always refers to departure')
  await page.getByRole('link', { name: 'Airlines', exact: true }).click()
  await expect(page).toHaveURL(/hours=0/)
  await expect(page).toHaveURL(/tab=rank/)
})
for (const width of [375, 768, 1024, 1440]) {
  test('Responsive Command Center ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mock(page)
    for (const route of [
      '/overview?years=2025',
      '/streaming?source=simulated&pipeline=command-browser-fixture&tab=airports&hours=0&scope=origin',
    ]) {
      await page.goto(route)
      await expect(page.getByTestId('route-map')).toBeVisible()
      await page.waitForTimeout(250)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy()
      await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
      await page.screenshot({
        path: path.join(
          folder,
          (route.startsWith('/overview') ? 'overview' : 'stream-airports') + '-' + width + '.png',
        ),
        fullPage: false,
      })
    }
  })
}
test('Errors keep previous data, source notes expose truncation, and refresh can pause', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/streaming?source=simulated&pipeline=command-browser-fixture&hours=0')
  await expect(page.getByTestId('kpi-flights')).toHaveText('72')
  await page.getByRole('button', { name: 'Pause UI', exact: true }).click()
  await expect(page).toHaveURL(/paused=1/)
  await page.route('**/api/v1/streaming/windows?**', (route) =>
    route.fulfill({ status: 503, json: { detail: 'Test connection failure' } }),
  )
  await page.getByRole('button', { name: 'Refresh data', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Test connection failure')
  await expect(page.getByTestId('kpi-flights')).toHaveText('72')
})

test('Navigation removes PDF Reference, Filters and Data Health entries', async ({ page }) => {
  await mock(page)
  await page.goto('/overview?years=2025')
  await page.getByRole('button', { name: 'Expand menu', exact: true }).click()
  const sidebar = page.locator('.sidebar')
  await expect(sidebar.getByRole('button', { name: 'PDF Reference', exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: 'Filters', exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole('link', { name: 'Data Health', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Airlines', exact: true })).toBeVisible()
})

test('Absent streaming delay stays unknown; incomplete distribution is not synthesized', async ({
  page,
}) => {
  await mock(page)
  await page.route('**/api/v1/streaming/windows?**', async (route) => {
    const body = fixture('stream-all')
    for (const key of [
      'dep_n',
      'on_time',
      'delayed15',
      'delayed60',
      'otp_departure',
      'avg_dep_delay_pos',
      'delay_coverage_rate',
    ])
      body.data.totals[key] = null
    body.data.profile.distribution = {
      complete: false,
      statistics: [],
      bins: [],
      expected_groups: 1,
      available_groups: 0,
    }
    await route.fulfill({ json: body })
  })
  await page.goto('/streaming?source=simulated&pipeline=command-browser-fixture&hours=0')
  await expect(page.getByTestId('kpi-otp_departure')).toHaveText('—')
  await expect(page.getByTestId('kpi-delay_coverage_rate')).toHaveText('—')
  await expect(page.locator('.insight-rail').first()).toContainText('No matching data available')
  await expect(page.locator('.command-bottom .stream-empty')).toHaveCount(1)
})

test('Route drawer exposes only supplement-backed airline share and restores focus', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/routes?years=2025')
  const route = page.locator('.rank-row').first()
  await expect(route).toBeVisible()
  await route.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Selection Details', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Airlines on Route')
  await expect(dialog).toContainText('No matching data available') // fixture deliberately has no route_carrier supplement
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(route).toBeFocused()
})

test('Historical count coverage and disruption detail use available sufficient statistics', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/status?years=2025')
  const coverage = page
    .locator('.chart-panel')
    .filter({ has: page.getByRole('heading', { name: 'Historical Coverage', exact: true }) })
  await coverage
    .getByRole('button', { name: 'Information Historical Coverage', exact: true })
    .click()
  await expect(page.getByRole('dialog').locator('tbody')).toContainText('count:')
  await page.keyboard.press('Escape')
  await page.goto('/distributions?years=2025')
  await page.getByText('Approximate Violin & Causes · H31/H34/H36', { exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Cancellations & Diversions', exact: true }),
  ).toBeVisible()
})

test('Photographic glass theme keeps primary view quiet and details available', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/airports?years=2025')
  await expect(page.getByTestId('route-map')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.fonts.check('400 16px "Aero Inter"'))).toBeTruthy()
  const visual = await page
    .locator('.command-kpis .kpi-card')
    .first()
    .evaluate((el) => ({
      blur: getComputedStyle(el).backdropFilter,
      radius: getComputedStyle(el).borderRadius,
      photo: getComputedStyle(document.querySelector('.app-shell')!, '::before').backgroundImage,
    }))
  expect(visual.blur).toContain('blur')
  expect(parseInt(visual.radius)).toBeGreaterThanOrEqual(20)
  expect(visual.photo).toContain('/images/aerodata-earth.png')
  expect((await page.request.get('/images/aerodata-earth.png')).ok()).toBeTruthy()
  await expect(page.locator('.hero-display')).toBeVisible()
  await expect(page.getByText('Full snapshot', { exact: true })).not.toBeVisible()
  await expect(page.getByText('Gray = missing metric', { exact: true })).not.toBeVisible()
  await expect(page.locator('.kpi-foot').first()).not.toBeVisible()
  await expect(page.locator('#dataset-table')).not.toHaveAttribute('open')
  await page.getByRole('button', { name: 'Map Information', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Map Information' })).toContainText(
    'not aircraft GPS positions',
  )
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Source Information', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Source Information' })).toContainText('Snapshot')
  await page.keyboard.press('Escape')
  await page.getByRole('heading', { name: 'Airport Insights', exact: true }).click()
  await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
  await page.screenshot({ path: path.join(folder, 'glass-airports-hero.png') })
})

test('Glass Explore keeps analysis notes in an information drawer', async ({ page }) => {
  await mock(page)
  await page.goto('/visualizations?year=2025')
  await expect(page.getByRole('heading', { name: 'Advanced Analytics', exact: true })).toBeVisible()
  await expect(page.getByTestId('route-map')).toBeVisible()
  await expect(page.locator('.lab-toolbar')).not.toContainText('Snapshot')
  await page.getByRole('button', { name: 'Analysis Information', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Snapshot')
  await page.keyboard.press('Escape')
  await page.getByRole('heading', { name: 'Advanced Analytics', exact: true }).click()
  await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
  await page.screenshot({ path: path.join(folder, 'glass-explore-hero.png') })
})

test('Glass mobile map controls fit the card and navigation stays usable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 })
  await mock(page)
  await page.goto('/overview?years=2025')
  await expect(page.getByTestId('route-map')).toBeVisible()
  const card = await page.locator('.command-map').boundingBox()
  const buttons = await page.locator('.command-map .chart-actions button').all()
  for (const button of buttons) {
    const box = await button.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(card!.x)
    expect(box!.x + box!.width).toBeLessThanOrEqual(card!.x + card!.width + 1)
  }
  await page.getByRole('button', { name: 'Open menu', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'AERODATA navigation' })).toBeVisible()
  await page.getByRole('dialog').getByRole('link', { name: 'Airlines', exact: true }).click()
  await expect(page).toHaveURL(/airlines/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('/overview?years=2025')
  await expect(page.getByTestId('route-map')).toBeVisible()
  await page.screenshot({ path: path.join(folder, 'glass-mobile-hero.png') })
  await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 900))
  await page.screenshot({ path: path.join(folder, 'glass-mobile-scrolled.png') })
})

test('Glass theme also covers the time and seasonality workspace', async ({ page }) => {
  await mock(page)
  await page.goto('/time?years=2025')
  await expect(page.getByTestId('aero-chart').first()).toBeVisible()
  const style = await page
    .locator('.chart-panel')
    .first()
    .evaluate((el) => ({
      blur: getComputedStyle(el).backdropFilter,
      radius: getComputedStyle(el).borderRadius,
    }))
  expect(style.blur).toContain('blur')
  expect(parseInt(style.radius)).toBeGreaterThanOrEqual(20)
  await page.screenshot({ path: path.join(folder, 'glass-seasonality.png') })
  await page.goto('/overview?years=2025&explore=1')
  await expect(page.getByTestId('kpi-flights')).toBeVisible()
  expect(
    await page
      .locator('.kpi-card')
      .first()
      .evaluate((el) => getComputedStyle(el).backdropFilter),
  ).toContain('blur')
  await expect(page.locator('.kpi-foot').first()).not.toBeVisible()
})

test('English UI includes accessible controls, methodology, tables and US number formatting', async ({
  page,
}) => {
  await mock(page)
  await page.goto('/overview?years=2025')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(
    page.getByRole('heading', { name: 'Air Traffic Overview', exact: true }),
  ).toBeVisible()
  const count = fixture('overview').data.totals.flights
  await expect(page.getByTestId('kpi-flights')).toHaveText(
    new Intl.NumberFormat('en-US').format(count),
  )
  await expect(page.getByRole('button', { name: 'Refresh data', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Scope and methodology', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('not an aviation safety rating')
  await page.keyboard.press('Escape')
  await page.locator('#dataset-table > summary').click()
  await expect(page.getByRole('button', { name: 'Next page', exact: true })).toBeVisible()
  await expect(page.locator('.pagination')).toContainText('Page 1')
  await expect(page.getByRole('link', { name: 'Export CSV', exact: true })).toBeVisible()
  await page.locator('#dataset-table > summary').click()
  const visibleCopy = await page.locator('body').innerText()
  expect(visibleCopy).not.toMatch(/Tổng quan|Chuyến bay|Hãng bay|Bộ lọc|Làm mới|Chưa có|Sân bay/)
  await page.getByRole('heading', { name: 'Air Traffic Overview', exact: true }).click()
  await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
  await page.screenshot({ path: path.join(folder, 'english-overview.png') })
})

test('Routes never render the previous airline dataset while navigation is loading', async ({
  page,
}) => {
  await mock(page)
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/v1/historical/routes?**', async (route) => {
    await pending
    await route.fulfill({ json: fixture('routes') })
  })
  const keyWarnings: string[] = []
  page.on('console', (msg) => {
    if (msg.text().includes('same key')) keyWarnings.push(msg.text())
  })
  await page.goto('/airlines?years=2025')
  await expect(page.locator('.rank-list .rank-row')).toHaveCount(6)
  await Promise.all([
    page.waitForRequest('**/api/v1/historical/routes?**'),
    page.locator('.sidebar a[href^="/routes"]').click(),
  ])
  try {
    await expect(page.locator('.loading-state')).toBeVisible({ timeout: 2000 })
    await expect(page.locator('.rank-list')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.locator('.rank-list .rank-row')).toHaveCount(6)
  await expect(page.locator('.rank-list')).not.toContainText('undefined')
  for (const row of await page.locator('.rank-row b').allTextContents()) {
    expect(row).toMatch(/^[A-Z0-9]{3} → [A-Z0-9]{3}$/)
  }
  expect(keyWarnings).toEqual([])
  await page.screenshot({ path: path.join(folder, 'routes-navigation-fixed.png') })
})

for (const width of [375, 1536]) {
  test('AERODATA fills the viewport and contains scrolling at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await mock(page)
    await page.goto('/overview?years=2025')
    await expect(page.getByTestId('route-map')).toBeVisible()
    await expect(page.getByRole('link', { name: 'AERODATA home', exact: true })).toBeVisible()
    await expect(page).toHaveTitle('AERODATA · Air Traffic Observatory')
    const top = await page.locator('.topbar').boundingBox()
    expect(top!.x).toBe(0)
    expect(top!.y).toBe(0)
    expect(top!.width).toBe(width)
    const brand = await page
      .locator('.command-brand b')
      .evaluate((el) => getComputedStyle(el).fontWeight)
    expect(Number(brand)).toBeGreaterThanOrEqual(800)
    for (const selector of ['.page-heading h1', '.hero-display']) {
      const style = await page.locator(selector).evaluate((el) => ({
        weight: getComputedStyle(el).fontWeight,
        shadow: getComputedStyle(el).textShadow,
      }))
      expect(Number(style.weight)).toBeGreaterThanOrEqual(800)
      expect(style.shadow).not.toBe('none')
    }
    const logo = await page.request.get('/images/aerodata-logo.svg')
    expect(logo.ok()).toBeTruthy()
    expect(await logo.text()).not.toContain('<image')
    expect(await logo.text()).not.toContain('<rect')
    expect((await page.request.get('/images/aerodata-earth.png')).ok()).toBeTruthy()
    await page.screenshot({ path: path.join(folder, 'aerodata-' + width + '-top.png') })
    await page.locator('#main-content').focus()
    await page.keyboard.press('PageDown')
    await expect
      .poll(() => page.locator('.main-shell').evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0)
    await page.locator('.main-shell').evaluate((el) => el.scrollTo(0, 800))
    await expect
      .poll(() => page.locator('.main-shell').evaluate((el) => el.scrollTop))
      .toBeGreaterThan(500)
    const layout = await page.evaluate(() => ({
      bodyScroll: window.scrollY,
      rootHeight: document.documentElement.scrollHeight,
      viewportHeight: innerHeight,
      shell: document.querySelector('.app-shell')!.getBoundingClientRect().toJSON(),
      header: document.querySelector('.topbar')!.getBoundingClientRect().toJSON(),
      bgInset: getComputedStyle(document.querySelector('.app-shell')!, '::before').inset,
    }))
    expect(layout.bodyScroll).toBe(0)
    expect(layout.rootHeight).toBe(layout.viewportHeight)
    expect(layout.shell.y).toBe(0)
    expect(layout.shell.height).toBe(900)
    expect(layout.header.y).toBe(0)
    expect(layout.bgInset).toBe('0px')
    await page.screenshot({ path: path.join(folder, 'aerodata-' + width + '-scrolled.png') })
  })
}

for (const [url, label] of [
  ['/airlines?years=2025', 'Compare airlines'],
  ['/airports?years=2025', 'Compare departure airports'],
  [
    '/streaming?source=simulated&pipeline=command-browser-fixture&hours=0&scope=carrier&tab=rank',
    'Compare airlines',
  ],
  [
    '/streaming?source=simulated&pipeline=command-browser-fixture&hours=0&scope=origin&tab=airports',
    'Compare departure airports',
  ],
]) {
  test(
    'Checkbox comparisons preserve the default and select multiple groups: ' + url,
    async ({ page }) => {
      await mock(page)
      await page.goto(url)
      const picker = page.locator('.dimension-picker')
      await picker.locator('summary').click()
      await expect(picker).toContainText('All · default')
      await expect(page.locator('.rank-row')).toHaveCount(url.includes('streaming') ? 3 : 6)
      const names = (await picker.locator('.dimension-options label').allTextContents())
        .map((x) => x.trim())
        .slice(0, 2)
      expect(names).toHaveLength(2)
      for (const name of names) await picker.getByRole('checkbox', { name, exact: true }).check()
      await expect(page.locator('.rank-row')).toHaveCount(2)
      expect((await page.locator('.rank-row b').allTextContents()).sort()).toEqual(
        [...names].sort(),
      )
      await picker.getByRole('button', { name: 'Reset to all', exact: true }).click()
      await expect(page.locator('.rank-row')).toHaveCount(url.includes('streaming') ? 3 : 6)
      await page.screenshot({
        path: path.join(
          folder,
          'checkbox-' +
            (url.includes('streaming') ? 'stream-' : 'history-') +
            (label.includes('airlines') ? 'airlines' : 'airports') +
            '.png',
        ),
      })
    },
  )
}

test('Every map supports fullscreen expansion and restores the page', async ({ page }) => {
  await mock(page)
  await page.goto('/airports?years=2025')
  await expect(page.getByTestId('route-map')).toBeVisible()
  await page.getByRole('button', { name: 'Fullscreen map', exact: true }).click()
  const expanded = page.locator('.map-expanded')
  await expect(expanded).toBeVisible()
  const box = await expanded.boundingBox()
  expect(box!.x).toBe(0)
  expect(box!.y).toBe(0)
  expect(box!.width).toBe(page.viewportSize()!.width)
  await page.screenshot({ path: path.join(folder, 'map-fullscreen.png') })
  await page.getByRole('button', { name: 'Exit fullscreen map', exact: true }).click()
  await expect(page.locator('.map-expanded')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Fullscreen map', exact: true })).toBeFocused()
})

test('Horizontal bars allocate a row for every cause and airline', async ({ page }) => {
  await mock(page)
  await page.goto('/overview?years=2025')
  const causes = page
    .locator('.chart-panel')
    .filter({ has: page.getByRole('heading', { name: 'Delay Causes', exact: true }) })
  const box = await causes.getByTestId('aero-chart').boundingBox()
  expect(box!.height).toBeGreaterThanOrEqual(270)
  await page.getByRole('button', { name: 'Information Delay Causes', exact: true }).click()
  await expect(page.getByRole('dialog').locator('tbody tr')).toHaveCount(5)
  await page.keyboard.press('Escape')
  await page.goto('/distributions?years=2025')
  const recovery = page
    .locator('.chart-panel')
    .filter({ has: page.getByRole('heading', { name: 'Delay Recovery', exact: true }) })
  const recoveryBox = await recovery.getByTestId('aero-chart').boundingBox()
  expect(recoveryBox!.height).toBeGreaterThan(350)
  await recovery.screenshot({ path: path.join(folder, 'bars-recovery-readable.png') })
  await page.screenshot({ path: path.join(folder, 'bars-readable.png') })
})

test('Advanced flight views use real bound supplements and expose flight inspection', async ({
  page,
}) => {
  await mock(page)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/visualizations?year=2025&view=flights')
  await expect(page.getByRole('heading', { name: 'Flight Explorer', exact: true })).toBeVisible()
  await expect(page.locator('.flight-records tbody tr')).toHaveCount(250)
  const wide = await page
    .getByRole('heading', { name: 'Weekday × Departure Hour', exact: true })
    .locator('..')
    .locator('..')
    .boundingBox()
  expect(wide!.width).toBeGreaterThan(1000)
  for (const title of [
    'Weekday × Departure Hour',
    'Distance × Arrival Delay',
    'Scheduled vs Actual Flight Times',
    'Aircraft Activity by Tail Number',
    'Aircraft Delay Transitions',
  ]) {
    const panel = page
      .locator('.chart-panel')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await expect(panel.getByTestId('aero-chart')).toBeVisible()
  }
  const first = fixture('visualizations').data.profile.flight_analytics.flights[0]
  await page
    .getByRole('searchbox', { name: 'Search flight records', exact: true })
    .fill(String(first.flight_number))
  await page
    .getByRole('button', {
      name: `Inspect flight ${first.carrier} ${first.flight_number}`,
      exact: true,
    })
    .first()
    .click()
  await expect(page.locator('.flight-detail')).toContainText(String(first.flight_number))
  await page.evaluate(() => document.querySelector('.main-shell')?.scrollTo(0, 0))
  await page.screenshot({ path: path.join(folder, 'advanced-flight-analytics.png') })
  expect(errors).toEqual([])
})

for (const [view, label, metric, summary, headings] of [
  ['overview', 'Calendar metric', 'flights', '', []],
  [
    'airports',
    'Airport monthly metric',
    'flights',
    'Airline Concentration & Airport Directory',
    ['Airline Concentration by Airport', 'Delay Causes by Departure Airport'],
  ],
  [
    'routes',
    'Route matrix metric',
    'otp_scheduled',
    'Network Centrality & Route Delay Baselines',
    ['Airport Centrality Network', 'Route Delay vs Origin Baseline'],
  ],
] as const) {
  test('Historical metric controls and advanced rollups: ' + view, async ({ page }) => {
    await mock(page)
    await page.goto('/' + view + '?years=2025')
    await page.getByLabel(label, { exact: true }).selectOption(metric)
    await expect(page).toHaveURL(new RegExp(metric))
    if (summary) await page.getByText(summary, { exact: true }).click()
    for (const name of headings)
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  })
}
