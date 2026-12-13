import { chromium } from '@playwright/test'
const base = process.argv[2], out = process.argv[3]
const b = await chromium.launch()
const errors = []
for (const [name, w, h] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } })
  p.on('console', (m) => m.type() === 'error' && errors.push(name + ': ' + m.text()))
  p.on('pageerror', (e) => errors.push(name + ': ' + e.message))
  await p.goto(base + '/', { waitUntil: 'networkidle' })
  await p.screenshot({ path: `${out}/${name}-home.png`, fullPage: true })
  const study = await (await p.request.get(base + '/api/v1/studies/latest')).json()
  await p.goto(`${base}/study/${study.publication_id}`, { waitUntil: 'networkidle' })
  await p.screenshot({ path: `${out}/${name}-study.png`, fullPage: true })
  const ev = await (await p.request.get(`${base}/api/v1/studies/${study.publication_id}/events?tab=eligible&limit=3`)).json()
  if (ev.events.length) {
    await p.goto(`${base}/study/${study.publication_id}/event/${ev.events[0].event_id}`, { waitUntil: 'networkidle' })
    await p.screenshot({ path: `${out}/${name}-event.png`, fullPage: true })
  }
  await p.goto(`${base}/guess/${study.publication_id}`, { waitUntil: 'networkidle' })
  await p.screenshot({ path: `${out}/${name}-guess.png`, fullPage: true })
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  if (overflow) errors.push(name + ': horizontal overflow on guess page')
  await p.close()
}
await b.close()
console.log(errors.length ? errors.join('\n') : 'no console errors')
