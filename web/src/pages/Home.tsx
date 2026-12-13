import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Envelope, StudyView } from '../api/client'
import { day, int, pct, shortMint, signed, signedPct, stamp, usd } from '../api/format'
import { DotPlot, EventChart, METRICS, metricRows, type Metric } from '../components/Charts'
import { Credit, Delta, Loading, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Home() {
  const latest = useApi<Envelope>('/studies/latest')
  const id = latest.data?.publication_id
  const study = useApi<StudyView>(id ? `/studies/${id}` : null)
  if (latest.error) return <Problem error={latest.error} retry={latest.retry} />
  if (study.error) return <Problem error={study.error} retry={study.retry} />
  if (!study.data) return <Loading />
  return <HomeBody data={study.data} />
}

function HomeBody({ data }: { data: StudyView }) {
  const s = data.summary
  const nav = useNavigate()
  const [metric, setMetric] = useState<Metric>('buyers')
  const [log, setLog] = useState(true)
  const [k, setK] = useState(0)
  const pts = s.points as any[]
  const order = useMemo(() => [...pts].sort((a, b) => Math.abs(a.delta - (s.median ?? 0)) - Math.abs(b.delta - (s.median ?? 0)) || (a.mint < b.mint ? -1 : 1)), [pts, s.median])
  const featured = order.length ? order[k % order.length] : null
  const ev = useApi<any>(featured ? `/studies/${data.publication_id}/events/${featured.event_id}` : null)
  const go = (eid: string) => nav(`/study/${data.publication_id}/event/${eid}`)
  const { have, missing } = metricRows(pts, metric)
  useEffect(() => { document.title = 'Listed · ' + s.headline }, [s.headline])
  const prelim = s.tier !== 'distribution'
  return (
    <>
      <p className="kicker">Solana tokens newly activated on CoinGecko · study dated {day(data.as_of)}</p>
      <h1>{s.headline}</h1>
      <p className="dek">{s.subhead}</p>
      <p className="meta">
        <strong>{int(s.n)}</strong> of <strong>{int(s.funnel[0].count)}</strong> recent CoinGecko activations qualify: Solana-only community and protocol tokens with a complete day before
        and day after, activated {day(s.coverage.sample_earliest)} to {day(s.coverage.sample_latest)} (UTC). Every included and excluded token is listed.{' '}
        <Link to={`/study/${data.publication_id}`}>Inspect or challenge this finding</Link>
      </p>
      {prelim && s.n > 0 && <p className="notice preliminary small">Preliminary: {s.tier === 'cases' ? 'fewer than five tokens qualify, so no group statistic is shown as a finding.' : `a descriptive pilot of ${s.n} tokens. No interval and no generalization.`}</p>}

      {featured && (
        <section className="card" aria-labelledby="where">
          <h2 id="where" style={{ marginTop: 0 }}>Where the listing falls on one token’s chart</h2>
          <p className="meta">
            <strong>{featured.name}</strong> ({featured.symbol.toUpperCase()}) · mint <span className="mint">{shortMint(featured.mint)}</span> · activated {stamp(featured.t0)}
          </p>
          {ev.data ? <EventChart series={ev.data.event.series} t0={featured.t0} candles={ev.data.event.candles} height={270} /> : <Loading what="the chart" />}
          <div className="row">
            <div className="stat before"><div className="v">{int(featured.before)}</div><div className="l">distinct buying addresses, day before</div></div>
            <div className="stat after"><div className="v">{int(featured.after)}</div><div className="l">distinct buying addresses, day after</div></div>
            <div className="stat"><div className="v"><Delta v={featured.delta} /></div><div className="l">change for this token (study median {signed(s.median, 1)})</div></div>
          </div>
          <div className="actions">
            <button onClick={() => setK((x) => x + 1)}>Try another token</button>
            <Link className="btn ghost" to={`/study/${data.publication_id}/event/${featured.event_id}`}>Trace this token to its transactions</Link>
            <Link className="btn ghost" to={`/study/${data.publication_id}`}>Challenge this finding</Link>
          </div>
          <Credit env={data} />
        </section>
      )}

      <h2>Every token, before and after</h2>
      <div className="actions" style={{ marginTop: 4 }}>
        <div className="seg" role="group" aria-label="Measure">
          {METRICS.map((m) => <button key={m.id} aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>{m.label}</button>)}
        </div>
        {(metric === 'buyers' || metric === 'volume') && (
          <div className="seg" role="group" aria-label="Scale">
            <button aria-pressed={log} onClick={() => setLog(true)}>Log scale</button>
            <button aria-pressed={!log} onClick={() => setLog(false)}>Linear</button>
          </div>
        )}
      </div>
      <p className="meta" aria-live="polite">{denominator(metric, s, have.length, missing)}</p>
      {(metric === 'buyers' || metric === 'volume') && (
        <div className="legend"><span><span className="sq" style={{ background: 'var(--violet)' }} />day before activation</span><span><span className="dot" style={{ background: 'var(--green)' }} />day after activation</span><span>one row per token; select a row to trace it</span></div>
      )}
      <DotPlot points={pts} metric={metric} log={log} onPick={go} />
      <Credit env={data} />
      <details>
        <summary>Show these values as a table</summary>
        <div className="tablewrap"><table>
          <thead><tr><th>Token</th><th>Mint</th><th className="num">Before</th><th className="num">After</th><th className="num">Change</th><th className="num">Repeat buying</th><th className="num">Price</th></tr></thead>
          <tbody>{pts.map((p) => (
            <tr key={p.event_id}>
              <td><Link to={`/study/${data.publication_id}/event/${p.event_id}`}>{p.name}</Link> <span className="muted">{p.symbol.toUpperCase()}</span></td>
              <td className="mint">{shortMint(p.mint)}</td><td className="num">{int(p.before)}</td><td className="num">{int(p.after)}</td>
              <td className="num"><Delta v={p.delta} /></td>
              <td className="num">{p.repeat_ratio === null ? 'n/a' : `${int(p.returned)} of ${int(p.appeared)} (${pct(p.repeat_ratio)})`}</td>
              <td className="num">{signedPct(p.price_change)}</td>
            </tr>))}</tbody>
        </table></div>
      </details>

      <div className="row" style={{ marginTop: 26 }}>
        <section className="card">
          <h3 style={{ marginTop: 0 }}>Repeat buying</h3>
          {s.repeat.tokens ? (
            <p>Of <strong>{int(s.repeat.pooled.appeared)}</strong> address–token pairs that bought on day one without having bought the day before, <strong>{int(s.repeat.pooled.returned)}</strong> bought
              again the following day ({pct(s.repeat.pooled.rate, 1)}, weighted by address–token pairs). The median token’s rate is <strong>{pct(s.repeat.median_rate, 1)}</strong> across {int(s.repeat.tokens)} tokens.</p>
          ) : <p className="muted">No token has a complete second-day window yet.</p>}
          <p className="small muted">Addresses, not people. “New” means absent in the prior 24 hours, not a first-ever purchase. This measures repeat buying, not continued holding.</p>
        </section>
        <section className="card">
          <h3 style={{ marginTop: 0 }}>Was the listing day unusual?</h3>
          {s.timing.reason ? <p className="muted">Too few tokens have both periods complete for the timing check.</p> : (
            <p>For the same {int(s.timing.n)} tokens, shifting the “event” back 72 hours gives a median change of <strong>{signed(s.timing.median_shifted, 1)}</strong>, against <strong>{signed(s.timing.median_actual, 1)}</strong> at
              the real activation. The real change was larger for {int(s.timing.actual_larger)} of {int(s.timing.n)}.</p>)}
          <p className="small muted">A similar jump three days earlier weakens the case that activation day was special. This is a check, not a causal estimate.</p>
        </section>
        <section className="card">
          <h3 style={{ marginTop: 0 }}>Coverage</h3>
          <ul className="funnel">{s.funnel.map((f: any) => <li key={f.stage}><span>{f.label}</span><strong>{int(f.count)}</strong></li>)}</ul>
          <p className="small muted">{s.coverage.note}</p>
        </section>
      </div>
      <p className="meta">Median gross observed swap volume change per token: <strong>{s.volume.n ? usd(s.volume.median) : 'n/a'}</strong> (N={int(s.volume.n)}). Median price change, last hour before to hour 23–24 after:{' '}
        <strong>{s.price.n ? signedPct(s.price.median) : 'n/a'}</strong> (N={int(s.price.n)}). A volume change is not a change in people.</p>
      <div className="actions">
        <Link className="btn" to={`/study/${data.publication_id}`}>Open the full report and filters</Link>
        <Link className="btn ghost" to={`/guess/${data.publication_id}`}>Guess where a listing happened</Link>
        <a className="btn ghost" href={`/api/v1/studies/${data.publication_id}/card.png`} target="_blank" rel="noopener">Weekly-style share card</a>
      </div>
    </>
  )
}

function denominator(metric: Metric, s: any, have: number, missing: number) {
  const miss = missing ? ` ${missing} token${missing === 1 ? ' has' : 's have'} this measure unavailable and ${missing === 1 ? 'is' : 'are'} not drawn.` : ''
  if (metric === 'buyers') return `Distinct transaction senders that bought each token, day before vs day after. N = ${have} tokens; ${s.higher} higher, ${s.ties} unchanged, ${s.lower} lower. Median change ${signed(s.median, 1)}.` + miss
  if (metric === 'volume') return `Gross observed swap volume in USD (buys and sells; multi-hop trades can add more than one leg). N = ${have} tokens with every trade priced.` + miss
  if (metric === 'price') return `Median trade price in the hour before activation vs hour 23 to 24 after. N = ${have} tokens with at least three priced trades in both hours.` + miss
  return `Share of new day-one buying addresses that bought again on day two. N = ${have} tokens with a complete second day and at least one new address.` + miss
}
