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
  await page.getByRole('link', { name: 'See the proof for this token' }).click()
  await expect(page.getByRole('heading', { name: 'Proof: trades checked on Solana' })).toBeVisible()
  await expect(page.locator('.formula').first()).toContainText('Δ = |B| − |A|')
  await page.getByRole('button', { name: /bought again on day two/ }).click()
  await expect(page.getByRole('region', { name: 'How repeat buying is computed' })).toBeVisible()
  await noOverflow(page)
  expect(external).toEqual([])            // the browser never contacts CoinGecko or an RPC host
})

test('filtering out the biggest five changes N, survives reload and resets', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Test this result yourself', exact: true }).first().click()
  await expect(page.getByText('These are the standard rules')).toBeVisible()
  await page.getByLabel('Remove the five most-traded tokens').click()
  await expect(page.getByLabel('Remove the five most-traded tokens')).toBeChecked()
  await expect(page.getByText('Your rules are on.', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/drop5=1/)
  const edited = await page.locator('.change').innerText()
  await page.reload()
  await expect(page.locator('.change')).toContainText(edited.split('\n')[0])
  const csv = await page.request.get(page.url().replace('/study/', '/api/v1/studies/').replace('?', '/summary.csv?'))
  const n = Number(/to (\d+) tokens/.exec(edited)![1])
  expect((await csv.text()).split('\n').filter((l) => l.startsWith('token,')).length).toBe(n)
  await page.getByRole('button', { name: 'Left out' }).click()
  await expect(page.getByText('Removed: one of the five most-traded tokens').first()).toBeVisible()
  await page.getByRole('button', { name: 'Back to the standard rules' }).click()
  await expect(page.getByText('These are the standard rules')).toBeVisible()
  await noOverflow(page)
})

test('duplicate ticker shows two separate mints', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Open the full report' }).click()
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByPlaceholder('Search by ticker, name or token address').fill('HUSS')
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
  await expect(page.getByText(/CoinGecko listed it at/)).toBeVisible()
  await expect(page.getByText(/Picking the tallest bar/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy my score' })).toBeVisible()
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

test('research navigation and hour selection work on compact screens', async ({ page, viewport }) => {
  await page.setViewportSize(viewport && viewport.width < 600 ? { width: 320, height: 568 } : { width: 768, height: 1024 })
  await page.goto('/')
  await page.getByRole('link', { name: 'Explore the hourly data' }).click()
  await expect(page).toHaveURL(/#hourly-activity$/)
  await expect(page.getByRole('heading', { name: 'When does the buying rush happen?' })).toBeInViewport()
  await noOverflow(page)

  await page.getByRole('link', { name: 'Methodology', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'How Listed measures a listing' })).toBeVisible()
  await noOverflow(page)
  await page.getByRole('link', { name: 'Guess the listing', exact: true }).click()
  await page.getByLabel('Your guess').selectOption('30')
  await expect(page.getByText(/Selected hour 31 of 48/)).toBeVisible()
  await page.getByRole('button', { name: 'Reveal the answer' }).click()
  await expect(page.getByText(/CoinGecko listed it at/)).toBeVisible()
  await noOverflow(page)
})

test('weekly report exports the weekly sample, and the register follows the counting rules', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Test this result yourself', exact: true }).first().click()
  await page.getByRole('button', { name: 'Last full week' }).click()
  await expect(page.locator('.change')).toContainText(/Showing listings from/)
  const n = Number(/to (\d+) tokens/.exec(await page.locator('.change').innerText())![1])
  const href = await page.getByRole('link', { name: 'Download summary (CSV)' }).getAttribute('href')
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
  await expect(page.getByText(/directly on Solana mainnet/)).toBeVisible()
  await page.getByRole('button', { name: 'Who is buying' }).click()
  await expect(page.getByText(/split by whether they bought the day before/)).toBeVisible()
})

test('extended analytics: subgroups, cite modal, short filter, exits drawer, archive, embed and OG tags', async ({ page }) => {
  await page.goto('/')
  // Dynamic OG tags injected on server-rendered HTML
  const homeHtml = await (await page.request.get('/')).text()
  expect(homeHtml).toContain('property="og:image"')
  expect(homeHtml).toContain('name="twitter:card" content="summary_large_image"')

  // Open full report, test short pool-age filter, subgroup breakdown, Cite & Embed dialog, and tokens.csv
  await page.getByRole('link', { name: 'Test this result yourself', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'When does the buying rush happen?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Does it hold for different kinds of token?' })).toBeVisible()
  await page.getByRole('button', { name: 'By trading age' }).click()
  await page.getByLabel('Include tokens that started trading less than a day before listing').click()
  await expect(page).toHaveURL(/short=1/)
  await page.getByRole('button', { name: 'Quote or embed' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Close this box' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await noOverflow(page)

  // Open an event page: verify Pre-buyer exits drawer, market structure, and token share card
  const id = page.url().split('/study/')[1].split('?')[0]
  await page.goto(`/study/${id}`)
  const firstToken = page.locator('table').last().locator('tbody tr a').first()
  await firstToken.click()
  await expect(page.getByRole('heading', { name: /Who did the buying, and where/ })).toBeVisible()
  await page.getByRole('button', { name: /sell the news/ }).click()
  await expect(page.getByRole('region', { name: 'How pre-buyer exits are computed' })).toBeVisible()
  await noOverflow(page)

  // Archive, embed, and Atom feed
  await page.goto('/history')
  await expect(page.getByRole('heading', { name: 'Earlier studies' })).toBeVisible()
  await noOverflow(page)

  await page.goto(`/embed/study/${id}`)
  await expect(page.getByRole('link', { name: /Open the full study on Listed/ })).toBeVisible()
  await noOverflow(page)

  const feed = await page.request.get('/feed.xml')
  expect(feed.status()).toBe(200)
  expect(await feed.text()).toContain('<feed xmlns="http://www.w3.org/2005/Atom">')
})

test('token lookup: suggestions carry the verdict, duplicate tickers stay separate, misses are explained', async ({ page }) => {
  await page.goto('/method')
  const box = page.getByRole('combobox', { name: 'Look up a token by name, ticker or address' })
  await box.fill('HUSS')
  const options = page.getByRole('listbox', { name: 'Matching tokens' }).getByRole('option')
  await expect(options).toHaveCount(2)
  await expect(options.first()).toContainText(/rush came|buyers|Not measured/i)
  await noOverflow(page)
  await box.press('ArrowDown')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/study\/[0-9a-f-]+\/event\/[0-9a-f-]+/)
  await expect(page.getByRole('heading', { name: 'The three days we compare' })).toBeVisible()
  // Enter without choosing a suggestion opens the full results page, which is linkable
  await page.getByRole('combobox', { name: 'Look up a token by name, ticker or address' }).first().fill('fixture')
  await page.getByRole('combobox', { name: 'Look up a token by name, ticker or address' }).first().press('Enter')
  await expect(page).toHaveURL(/\/search\?q=fixture/)
  await expect(page.getByRole('heading', { name: /The rush came before the listing for \d+ of \d+/ })).toBeVisible()
  await expect(page.locator('.search-results li').first()).toContainText(/buying wallets the day before|Not measured/)
  await noOverflow(page)
  await page.goto('/search?q=zzzz-not-a-token')
  await expect(page.getByText('No token matches “zzzz-not-a-token”.')).toBeVisible()
  await page.goto('/search')
  await expect(page.getByRole('heading', { name: 'Did the rush come before the listing?' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Biggest drop in buyers/ })).toBeVisible()
})
