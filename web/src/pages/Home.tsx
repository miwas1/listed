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
  // feature tokens whose sampled transactions were checked on Solana first, then the ones closest to the median
  const order = useMemo(() => [...pts].sort((a, b) => Number(b.evidence_checked >= 2) - Number(a.evidence_checked >= 2) || Math.abs(a.delta - (s.median ?? 0)) - Math.abs(b.delta - (s.median ?? 0)) || (a.mint < b.mint ? -1 : 1)), [pts, s.median])
  const featured = order.length ? order[k % order.length] : null
  const ev = useApi<any>(featured ? `/studies/${data.publication_id}/events/${featured.event_id}` : null)
  const go = (eid: string) => nav(`/study/${data.publication_id}/event/${eid}`)
  const { have, missing } = metricRows(pts, metric)
  useEffect(() => { document.title = 'Listed · ' + s.headline }, [s.headline])
  const prelim = s.tier !== 'distribution'
  const totalN = Math.max(1, s.n || 0)
  const funnelMax = Math.max(1, s.funnel?.[0]?.count ?? 1)

  return (
    <>
      <section className="hero-panel" aria-label="Study headline">
        <p className="kicker">
          <span className="kicker-pill">Solana tokens newly activated on CoinGecko · study dated {day(data.as_of)}</span>
        </p>
        <h1>{s.headline}</h1>
        <p className="dek">{s.subhead}</p>
        {s.turnover.tokens >= 5 && (
          <p className="dek">
            <strong>Yet the buyers changed.</strong> For {int(s.turnover.decliners_majority_new)} of the {int(s.turnover.decliners)} tokens that lost buying addresses, most of the addresses buying
            after the listing had not bought the day before. Across all {int(s.turnover.tokens)} tokens, the median share of day-after buying addresses that were new is {pct(s.turnover.median_new_share)}.
          </p>
        )}
        <div className="actions">
          <Link className="btn" to={`/guess/${data.publication_id}`}>Guess where a listing happened</Link>
          <Link className="btn ghost" to={`/study/${data.publication_id}`}>Challenge this finding</Link>
          <a className="btn ghost" href={`/api/v1/studies/${data.publication_id}/card.png`} target="_blank" rel="noopener">Share card</a>
          <a className="btn ghost" href={`/api/v1/studies/${data.publication_id}/summary.csv`}>Download CSV</a>
        </div>
        <p className="meta">
          <strong>{int(s.n)}</strong> of <strong>{int(s.funnel[0].count)}</strong> recent CoinGecko activations qualify: Solana-only community and protocol tokens with a complete day before
          and day after, activated {day(s.coverage.sample_earliest)} to {day(s.coverage.sample_latest)} (UTC). Every included and excluded token is listed.{' '}
          <Link to={`/study/${data.publication_id}`}>Inspect or challenge this finding</Link>
        </p>

        {s.n > 0 && (
          <div className="hero-kpis">
            <div className="kpi-tile">
              <span className="kpi-label">Direction across sample</span>
              <span className="kpi-value">
                <span className="pos">{int(s.higher)}</span>
                <span className="muted" style={{ fontSize: '0.68em', fontWeight: 600 }}> rose · </span>
                <span className="neg">{int(s.lower)}</span>
                <span className="muted" style={{ fontSize: '0.68em', fontWeight: 600 }}> fell</span>
              </span>
              <div className="split-bar" role="img" aria-label={`${s.higher} rose, ${s.ties} unchanged, ${s.lower} fell out of ${s.n}`}>
                {s.higher > 0 && <span className="seg-up" style={{ flex: s.higher / totalN }} />}
                {s.ties > 0 && <span className="seg-tie" style={{ flex: s.ties / totalN }} />}
                {s.lower > 0 && <span className="seg-down" style={{ flex: s.lower / totalN }} />}
              </div>
              <span className="kpi-sub">{int(s.ties)} unchanged · N = {int(s.n)} tokens</span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">Median buyer change</span>
              <span className="kpi-value"><Delta v={s.median} /></span>
              <span className="kpi-sub">
                {s.middle50 ? `Middle 50%: ${signed(s.middle50[0], 1)} to ${signed(s.middle50[1], 1)}` : 'Distinct buying addresses / token'}
              </span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">Next-day repeat buying</span>
              <span className="kpi-value">{s.repeat.tokens ? pct(s.repeat.pooled.rate, 1) : 'Pending'}</span>
              <span className="kpi-sub">
                {s.repeat.tokens
                  ? `Median token ${pct(s.repeat.median_rate, 1)} across ${int(s.repeat.tokens)} tokens`
                  : 'Waiting on complete day-two windows'}
              </span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">Qualifying coverage</span>
              <span className="kpi-value">{int(s.n)} <span className="muted" style={{ fontSize: '0.65em', fontWeight: 600 }}>/ {int(s.funnel[0].count)}</span></span>
              <span className="kpi-sub">{day(s.coverage.sample_earliest)} – {day(s.coverage.sample_latest)} UTC</span>
            </div>
          </div>
        )}
      </section>

      {prelim && s.n > 0 && (
        <div className="notice preliminary small" role="note">
          <strong>Preliminary:</strong> {s.tier === 'cases' ? 'fewer than five tokens qualify, so no group statistic is shown as a finding.' : `a descriptive pilot of ${s.n} tokens. No interval and no generalization.`}
        </div>
      )}

      {featured && (
        <section className="card" aria-labelledby="where">
          <div className="card-header">
            <div>
              <h2 id="where">Where the listing falls on one token’s chart</h2>
              <p className="meta" style={{ marginBottom: 0 }}>
                <strong>{featured.name}</strong> <span className="ticker-badge">{featured.symbol.toUpperCase()}</span>{' '}
                · mint <span className="mint">{shortMint(featured.mint)}</span> · activated {stamp(featured.t0)}
              </p>
            </div>
            <span className="tag info">Token {(k % order.length) + 1} of {int(order.length)}</span>
          </div>

          <div className="legend">
            <span><span className="dot" style={{ background: 'var(--violet)' }} />before activation</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />after activation</span>
            <span><span className="dot" style={{ background: 'var(--amber)' }} />pool hourly close (when available)</span>
          </div>

          <div className="chart-well">
            {ev.data ? <EventChart series={ev.data.event.series} t0={featured.t0} candles={ev.data.event.candles} height={290} /> : <Loading what="the chart" />}
          </div>

          <div className="row">
            <div className="stat before">
              <div className="v">{int(featured.before)}</div>
              <div className="l">distinct buying addresses, day before</div>
            </div>
            <div className="stat after">
              <div className="v">{int(featured.after)}</div>
              <div className="l">distinct buying addresses, day after</div>
            </div>
            <div className="stat accent">
              <div className="v"><Delta v={featured.delta} /></div>
              <div className="l">change for this token (study median {signed(s.median, 1)})</div>
            </div>
          </div>

          <p className="meta">
            Of the {int(featured.after)} addresses buying after the listing, <strong>{int(featured.appeared)}</strong> had not bought the day before and {int(featured.after - featured.appeared)} had.
            {featured.evidence_checked > 0 ? <> {int(featured.evidence_checked)} sampled transaction{featured.evidence_checked === 1 ? '' : 's'} for this token {featured.evidence_checked === 1 ? 'was' : 'were'} checked on Solana mainnet.</> : null}
          </p>

          <div className="actions">
            <button onClick={() => setK((x) => x + 1)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              Try another token
            </button>
            <Link className="btn ghost" to={`/study/${data.publication_id}/event/${featured.event_id}`}>Trace this token to its transactions</Link>
            <Link className="btn ghost" to={`/study/${data.publication_id}`}>Challenge this finding</Link>
          </div>
          <Credit env={data} />
        </section>
      )}

      <section className="card" aria-labelledby="cohort-heading">
        <div className="card-header">
          <div>
            <h2 id="cohort-heading">Every token, before and after</h2>
            <p className="meta" aria-live="polite" style={{ marginBottom: 0 }}>{denominator(metric, s, have.length, missing)}</p>
          </div>
        </div>

        <div className="toolbar">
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

        {metric === 'mix' && (
          <div className="legend">
            <span><span className="dot" style={{ background: '#b9aed0' }} />left: bought the day before only</span>
            <span><span className="dot" style={{ background: 'var(--ink)' }} />stayed: bought on both days</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />new: bought the day after only</span>
          </div>
        )}
        {(metric === 'buyers' || metric === 'volume') && (
          <div className="legend">
            <span><span className="sq" style={{ background: 'var(--violet)' }} />day before activation</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />day after activation</span>
            <span>one row per token · select a row to trace it</span>
          </div>
        )}

        <div className="chart-well">
          <DotPlot points={pts} metric={metric} log={log} onPick={go} />
        </div>

        <details>
          <summary>Show these values as a table</summary>
          <div className="tablewrap" tabIndex={0} role="region" aria-label="Per-token before and after table">
            <table>
              <thead>
                <tr>
                  <th>Token</th><th>Mint</th><th className="num">Before</th><th className="num">After</th>
                  <th className="num">Change</th><th className="num">Repeat buying</th><th className="num">Price</th>
                </tr>
              </thead>
              <tbody>
                {pts.map((p) => (
                  <tr key={p.event_id}>
                    <td><Link to={`/study/${data.publication_id}/event/${p.event_id}`}>{p.name}</Link> <span className="ticker-badge">{p.symbol.toUpperCase()}</span></td>
                    <td className="mono-cell">{shortMint(p.mint)}</td>
                    <td className="num">{int(p.before)}</td>
                    <td className="num">{int(p.after)}</td>
                    <td className="num"><Delta v={p.delta} /></td>
                    <td className="num">{p.repeat_ratio === null ? 'n/a' : `${int(p.returned)} of ${int(p.appeared)} (${pct(p.repeat_ratio)})`}</td>
                    <td className="num">{signedPct(p.price_change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <Credit env={data} />
      </section>

      <div className="row-3">
        <section className="card">
          <div>
            <h3>Repeat buying</h3>
            {s.repeat.tokens ? (
              <>
                <div className="kpi-value" style={{ fontSize: 30, fontWeight: 800, color: 'var(--ink)', marginBottom: 8 }}>
                  {pct(s.repeat.pooled.rate, 1)}
                </div>
                <p style={{ marginTop: 0 }}>
                  Of <strong>{int(s.repeat.pooled.appeared)}</strong> address–token pairs that bought on day one without having bought the day before, <strong>{int(s.repeat.pooled.returned)}</strong> bought
                  again the following day (weighted by address–token pairs). The median token’s rate is <strong>{pct(s.repeat.median_rate, 1)}</strong> across {int(s.repeat.tokens)} tokens.
                </p>
              </>
            ) : <p className="muted">No token has a complete second-day window yet.</p>}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>Addresses, not people. “New” means absent in the prior 24 hours, not a first-ever purchase. This measures repeat buying, not continued holding.</p>
        </section>

        <section className="card">
          <div>
            <h3>Was the listing day unusual?</h3>
            {s.timing.reason ? <p className="muted">Too few tokens have both periods complete for the timing check.</p> : (
              <>
                <div style={{ display: 'flex', gap: 18, marginBottom: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div className="small muted">Real activation</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink)' }}>{signed(s.timing.median_actual, 1)}</div>
                  </div>
                  <div>
                    <div className="small muted">72h earlier</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--muted)' }}>{signed(s.timing.median_shifted, 1)}</div>
                  </div>
                </div>
                <p style={{ marginTop: 0 }}>
                  For the same {int(s.timing.n)} tokens, shifting the “event” back 72 hours gives a median change of <strong>{signed(s.timing.median_shifted, 1)}</strong>, against <strong>{signed(s.timing.median_actual, 1)}</strong> at
                  the real activation. The real change was larger for {int(s.timing.actual_larger)} of {int(s.timing.n)}.
                </p>
              </>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>A similar jump three days earlier weakens the case that activation day was special. This is a check, not a causal estimate.</p>
        </section>

        <section className="card">
          <div>
            <h3>Coverage</h3>
            <ul className="funnel">
              {s.funnel.map((f: any) => (
                <li key={f.stage}>
                  <span className="funnel-bar" style={{ width: `${Math.max(4, Math.round((f.count / funnelMax) * 100))}%` }} aria-hidden="true" />
                  <span>{f.label}</span>
                  <strong>{int(f.count)}</strong>
                </li>
              ))}
            </ul>
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>{s.coverage.note}</p>
        </section>
      </div>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="meta" style={{ margin: 0 }}>
          Median gross observed swap volume change per token: <strong>{s.volume.n ? usd(s.volume.median) : 'n/a'}</strong> (N={int(s.volume.n)}).
          {' '}Median price change, last hour before to hour 23–24 after:{' '}
          <strong>{s.price.n ? signedPct(s.price.median) : 'n/a'}</strong> (N={int(s.price.n)}). A volume change is not a change in people.
        </p>
        <div className="actions" style={{ margin: 0 }}>
          <Link className="btn" to={`/study/${data.publication_id}`}>Open the full report and filters</Link>
          <Link className="btn ghost" to={`/guess/${data.publication_id}`}>Guess where a listing happened</Link>
          </div>
      </section>
    </>
  )
}

function denominator(metric: Metric, s: any, have: number, missing: number) {
  const miss = missing ? ` ${missing} token${missing === 1 ? ' has' : 's have'} this measure unavailable and ${missing === 1 ? 'is' : 'are'} not drawn.` : ''
  if (metric === 'buyers') return `Distinct transaction senders that bought each token, day before vs day after. N = ${have} tokens; ${s.higher} higher, ${s.ties} unchanged, ${s.lower} lower. Median change ${signed(s.median, 1)}.` + miss
  if (metric === 'mix') return `Distinct buying addresses per token, split by whether they bought the day before, the day after, or both. Sorted by the share of day-after addresses that were new. N = ${have} tokens with at least one buyer after the listing; ${s.turnover.majority_new} had a majority of new addresses.` + miss
  if (metric === 'volume') return `Gross observed swap volume in USD (buys and sells; multi-hop trades can add more than one leg). N = ${have} tokens with every trade priced.` + miss
  if (metric === 'price') return `Median trade price in the hour before activation vs hour 23 to 24 after. N = ${have} tokens with at least three priced trades in both hours.` + miss
  return `Share of new day-one buying addresses that bought again on day two. N = ${have} tokens with a complete second day and at least one new address.` + miss
}
