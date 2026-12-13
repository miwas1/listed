import { expect, test } from '@playwright/test'

const noOverflow = async (page: import('@playwright/test').Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)

test('headline traces to a token and its checked transactions', async ({ page }) => {
  const external: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) external.push(r.url()) })
  await page.goto('/')
  await expect(page.locator('h1')).toContainText(/tokens|listing/)
  await expect(page.getByText('SYNTHETIC TEST DATA')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Data by CoinGecko API' }).first()).toBeVisible()
  await page.getByRole('link', { name: 'Trace this token to its transactions' }).click()
  await expect(page.getByRole('heading', { name: 'Checked on Solana' })).toBeVisible()
  await expect(page.locator('.formula').first()).toContainText('Δ = |B| − |A|')
  await page.getByRole('button', { name: /bought again on day two/ }).click()
  await expect(page.getByRole('region', { name: 'How repeat buying is computed' })).toBeVisible()
  await noOverflow(page)
  expect(external).toEqual([])            // the browser never contacts CoinGecko or an RPC host
})

test('filtering out the biggest five changes N, survives reload and resets', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Challenge this finding', exact: true }).first().click()
  await expect(page.getByText('This is the public default sample')).toBeVisible()
  await page.getByLabel('Remove the five biggest by pre-event volume').click()
  await expect(page.getByLabel('Remove the five biggest by pre-event volume')).toBeChecked()
  await expect(page.getByText('Edited sample.', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/drop5=1/)
  const edited = await page.locator('.change').innerText()
  await page.reload()
  await expect(page.locator('.change')).toContainText(edited.split('\n')[0])
  const csv = await page.request.get(page.url().replace('/study/', '/api/v1/studies/').replace('?', '/summary.csv?'))
  const n = Number(/to (\d+) tokens/.exec(edited)![1])
  expect((await csv.text()).split('\n').filter((l) => l.startsWith('token,')).length).toBe(n)
  await page.getByRole('button', { name: 'Excluded' }).click()
  await expect(page.getByText('Removed: top five by pre-event volume').first()).toBeVisible()
  await page.getByRole('button', { name: 'Reset to the public default' }).click()
  await expect(page.getByText('This is the public default sample')).toBeVisible()
  await noOverflow(page)
})

test('duplicate ticker shows two separate mints', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Open the full report and filters' }).click()
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByPlaceholder('Search ticker, name or mint').fill('HUSS')
  await expect(page.locator('table').last().locator('tbody tr')).toHaveCount(2)
})

test('keyboard only: reveal an activation', async ({ page }) => {
  await page.goto('/guess')
  const chart = page.getByRole('group', { name: /48 hourly bars/ })
  await chart.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText(/Selected hour \d+ of 48/)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/The activation was at/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open this token’s full chart' })).toBeVisible()
  await noOverflow(page)
})

test('method page and unknown routes', async ({ page }) => {
  await page.goto('/method')
  await expect(page.getByRole('heading', { name: 'How Solana is used' })).toBeVisible()
  const r = await page.request.get('/api/v1/unknown')
  expect(r.status()).toBe(404)
  await page.goto('/study/00000000-0000-4000-8000-000000000000')
  await expect(page.getByText('Not found.')).toBeVisible({ timeout: 15000 })
})

test('weekly report exports the weekly sample, and the register follows the counting rules', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Challenge this finding', exact: true }).first().click()
  await page.getByRole('button', { name: 'Latest complete week' }).click()
  await expect(page.locator('.change')).toContainText(/Showing activations from/)
  const n = Number(/to (\d+) tokens/.exec(await page.locator('.change').innerText())![1])
  const href = await page.getByRole('link', { name: 'Download CSV' }).getAttribute('href')
  expect(href).toContain('from_day=')
  const csv = await (await page.request.get(href!)).text()
  expect(csv.split('\n').filter((l) => l.startsWith('token,')).length).toBe(n)
  // the register table must show the same numbers the filtered chart uses
  const id = page.url().split('/study/')[1].split('?')[0]
  const q = '?roundtrips=drop&dust=10'
  const s = await (await page.request.get(`/api/v1/studies/${id}${q}`)).json()
  const ev = await (await page.request.get(`/api/v1/studies/${id}/events${q}&tab=eligible&limit=200`)).json()
  const by = new Map(s.summary.points.map((p: { event_id: string; delta: number }) => [p.event_id, p.delta]))
  for (const e of ev.events) expect(e.delta).toBe(by.get(e.event_id))
})

test('home shows the turnover finding and a featured token with checked transactions', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Yet the buyers changed.')).toBeVisible()
  await expect(page.getByText(/checked on Solana mainnet/)).toBeVisible()
  await page.getByRole('button', { name: 'Who is buying' }).click()
  await expect(page.getByText(/split by whether they bought the day before/)).toBeVisible()
})
