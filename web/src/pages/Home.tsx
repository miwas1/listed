import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Envelope, StudyView } from '../api/client'
import { day, int, pct, shortMint, signed, signedPct, stamp, usd } from '../api/format'
import { DotPlot, EventChart, EventCurveChart, METRICS, metricRows, type Metric } from '../components/Charts'
import { CiteDialog } from '../components/CiteDialog'
import { TokenSearch } from '../components/TokenSearch'
import { Credit, Delta, Loading, Problem, ScrollTable, useApi } from '../components/Shared'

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
  const [chartMode, setChartMode] = useState<'buyers' | 'usd'>('buyers')
  const [curveIndexed, setCurveIndexed] = useState(true)
  const [k, setK] = useState(0)
  const pts = s.points as any[]
  // feature tokens whose sampled transactions were checked on Solana first, then the ones closest to the median
  const order = useMemo(() => [...pts].sort((a, b) => Number(b.evidence_checked >= 2) - Number(a.evidence_checked >= 2) || Math.abs(a.delta - (s.median ?? 0)) - Math.abs(b.delta - (s.median ?? 0)) || (a.mint < b.mint ? -1 : 1)), [pts, s.median])
  const featured = order.length ? order[k % order.length] : null
  const ev = useApi<any>(featured ? `/studies/${data.publication_id}/events/${featured.event_id}` : null)
  const featuredEvent = ev.data?.event?.event_id === featured?.event_id ? ev.data?.event : null
  const hasVolume = featuredEvent?.series?.usd?.some((value: string | null) => value !== null)
  const go = (eid: string) => nav(`/study/${data.publication_id}/event/${eid}`)
  const { have, missing } = metricRows(pts, metric)
  useEffect(() => { document.title = 'Listed · ' + s.headline }, [s.headline])
  const prelim = s.tier !== 'distribution'
  const totalN = Math.max(1, s.n || 0)
  const funnelMax = Math.max(1, s.funnel?.[0]?.count ?? 1)

  const fullReport = `/study/${data.publication_id}`
  const peakHour = s.event_curve?.peak_median_hour
  const preview = (s.event_curve?.hours as { hour: number; median: number | null }[] | undefined)
    ?.filter(({ hour }) => hour >= -24 && hour < 24)
  const exportsList = [
    { label: 'Summary (CSV)', href: `/api/v1/studies/${data.publication_id}/summary.csv` },
    { label: 'One row per token (CSV)', href: `/api/v1/studies/${data.publication_id}/tokens.csv` },
    { label: 'Everything (JSON)', href: `/api/v1/studies/${data.publication_id}/study.json` },
    { label: 'Share image (PNG)', href: `/api/v1/studies/${data.publication_id}/card.png`, external: true },
  ]

  return (
    <>
      {/* 1 · The answer */}
      <section className="hero-panel home-hero" aria-labelledby="study-headline">
        <div className="home-hero-copy">
          <p className="hero-context">Solana listing study <span aria-hidden="true">/</span> <time dateTime={new Date(data.as_of * 1000).toISOString()}>{day(data.as_of)}</time></p>
          <h1 id="study-headline">{s.headline}</h1>
          <p className="dek">{s.subhead}</p>
          <div className="actions">
            <Link className="btn hero-cta" to={fullReport}>
              Test this result yourself <span aria-hidden="true">↗</span>
            </Link>
            <Link className="btn hero-secondary" to={`/guess/${data.publication_id}`}>Guess where a listing happened</Link>
          </div>
        </div>
        {s.n >= 5 && preview?.some(({ median }) => median !== null) && (
          <ListingPreview hours={preview} />
        )}
      </section>

      {s.n > 0 && (
          <section className="hero-kpis" aria-label="Study at a glance">
            <div className="kpi-tile">
              <span className="kpi-label">More buyers or fewer?</span>
              <span className="kpi-value">
                <span className="pos">{int(s.higher)}</span>
                <span className="muted" style={{ fontSize: '0.68em', fontWeight: 600 }}> more · </span>
                <span className="neg">{int(s.lower)}</span>
                <span className="muted" style={{ fontSize: '0.68em', fontWeight: 600 }}> fewer</span>
              </span>
              <div className="split-bar" role="img" aria-label={`${s.higher} tokens had more buying wallets, ${s.ties} had the same, ${s.lower} had fewer, out of ${s.n}`}>
                {s.higher > 0 && <span className="seg-up" style={{ flex: s.higher / totalN }} />}
                {s.ties > 0 && <span className="seg-tie" style={{ flex: s.ties / totalN }} />}
                {s.lower > 0 && <span className="seg-down" style={{ flex: s.lower / totalN }} />}
              </div>
              <span className="kpi-sub">{int(s.ties)} unchanged · {int(s.n)} tokens in total</span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">Change for the typical token</span>
              <span className="kpi-value"><Delta v={s.median} /></span>
              <span className="kpi-sub">
                buying wallets{s.middle50 ? ` · middle half of tokens: ${signed(s.middle50[0], 1)} to ${signed(s.middle50[1], 1)}` : ''}
              </span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">New buyers who came back next day</span>
              <span className="kpi-value">{s.repeat.tokens ? pct(s.repeat.pooled.rate, 1) : 'Not yet'}</span>
              <span className="kpi-sub">
                {s.repeat.tokens
                  ? `${pct(s.repeat.median_rate, 1)} for the typical token · ${int(s.repeat.tokens)} tokens`
                  : 'Waiting for a full second day of data'}
              </span>
            </div>

            <div className="kpi-tile">
              <span className="kpi-label">Tokens measured</span>
              <span className="kpi-value">{int(s.n)} <span className="muted" style={{ fontSize: '0.65em', fontWeight: 600 }}>of {int(s.funnel[0].count)}</span></span>
              <span className="kpi-sub">listed {day(s.coverage.sample_earliest)} to {day(s.coverage.sample_latest)}</span>
            </div>
          </section>
      )}

      <details className="study-scope">
        <summary>How to read this study</summary>
        <p className="meta">
          We took the {int(s.funnel[0].count)} coins CoinGecko added most recently and kept the <strong>{int(s.n)}</strong> Solana
          tokens with full trading data. For each one we counted how many different wallets bought it in the 24 hours before the listing and in the 24 hours after.
          A wallet is not a person, and this shows what happened around a listing, not what the listing caused.
          {' '}<Link to="/method">Read the methodology</Link>.
        </p>
      </details>

      {prelim && s.n > 0 && (
        <div className="notice preliminary small" role="note">
          <strong>Early result:</strong> {s.tier === 'cases' ? 'fewer than five tokens qualify, so we show them one by one and draw no overall conclusion.' : `only ${s.n} tokens so far. Read this as a first look, not a general rule.`}
        </div>
      )}

      {/* 2 · The second finding */}
      {s.turnover.tokens >= 5 && (
        <section className="card finding" aria-labelledby="twist">
          <div>
            <p className="step">Buyer turnover</p>
            <h2 id="twist">Yet the buyers changed.</h2>
            {s.turnover.decliners > 0 && <p className="meta">
              For <strong>{int(s.turnover.decliners_majority_new)} of the {int(s.turnover.decliners)}</strong> tokens that lost buyers, most listing-day wallets hadn’t bought the day before.
            </p>}
          </div>
          <div className="finding-stat">
            <strong>{pct(s.turnover.median_new_share)}</strong>
            <span>Typical share of listing-day buyers who hadn’t bought the day before, across {int(s.turnover.tokens)} tokens</span>
          </div>
        </section>
      )}

      {/* Look up your own token */}
      {s.n > 0 && (
        <section className="card" aria-labelledby="lookup">
          <p className="step">Check your own token</p>
          <h2 id="lookup" style={{ marginTop: 0 }}>Did the rush come before its listing?</h2>
          <p className="meta" style={{ marginTop: 0 }}>
            Look up any of the {int(s.funnel[0].count)} coins CoinGecko listed most recently by name, ticker or Solana address. You get the same answer for that one token.
          </p>
          <TokenSearch studyId={data.publication_id} variant="page" />
        </section>
      )}

      {/* 3 · One example */}
      {featured && (
        <section className="card" aria-labelledby="where">
          <div className="card-header">
            <div>
              <p className="step">See it on one token</p>
              <h2 id="where">{featured.name}: the hours around its listing</h2>
              <p className="meta" style={{ marginBottom: 0 }}>
                <span className="ticker-badge">{featured.symbol.toUpperCase()}</span>{' '}
                · token address <span className="mint">{shortMint(featured.mint)}</span> · listed {stamp(featured.t0)}
              </p>
            </div>
            <span className="tag info">Token {(k % order.length) + 1} of {int(order.length)}</span>
          </div>

          <div className="toolbar" style={{ marginTop: 4 }}>
            <div className="legend" style={{ margin: 0 }}>
              <span><span className="dot" style={{ background: 'var(--violet)' }} />before the listing</span>
              <span><span className="dot" style={{ background: 'var(--green)' }} />after the listing</span>
              <span><span className="dot" style={{ background: 'var(--amber)' }} />price (when available)</span>
            </div>
            {hasVolume && (
              <div className="seg" role="group" aria-label="What the bars show">
                <button aria-pressed={chartMode === 'buyers'} onClick={() => setChartMode('buyers')}>Buying wallets per hour</button>
                <button aria-pressed={chartMode === 'usd'} onClick={() => setChartMode('usd')}>Dollars traded per hour</button>
              </div>
            )}
          </div>

          <div className="chart-well">
            {featuredEvent
              ? <EventChart series={featuredEvent.series} t0={featured.t0} candles={featuredEvent.candles} height={290} mode={hasVolume ? chartMode : 'buyers'} />
              : ev.error ? <Problem error={ev.error} retry={ev.retry} /> : <Loading what="the chart" />}
          </div>

          <div className="row">
            <div className="stat before">
              <div className="v">{int(featured.before)}</div>
              <div className="l">wallets bought it the day before</div>
            </div>
            <div className="stat after">
              <div className="v">{int(featured.after)}</div>
              <div className="l">wallets bought it the day after</div>
            </div>
            <div className="stat accent">
              <div className="v"><Delta v={featured.delta} /></div>
              <div className="l">change for this token (typical token: {signed(s.median, 1)})</div>
            </div>
          </div>

          <p className="meta">
            Of the {int(featured.after)} wallets buying after the listing, <strong>{int(featured.appeared)}</strong> had not bought the day before and {int(featured.after - featured.appeared)} had.
            {featured.evidence_checked > 0 ? <> We checked {int(featured.evidence_checked)} of this token’s sample trade{featured.evidence_checked === 1 ? '' : 's'} directly on Solana mainnet.</> : null}
          </p>

          <div className="actions">
            <button onClick={() => setK((x) => x + 1)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              Show another token
            </button>
            <Link className="btn ghost" to={`/study/${data.publication_id}/event/${featured.event_id}`}>See the proof for this token</Link>
          </div>
          <Credit env={data} />
        </section>
      )}

      {/* 4 · The pattern across all tokens */}
      {s.event_curve && s.n >= 5 && (
        <section className="card" id="hourly-activity" aria-labelledby="curve-heading">
          <div className="card-header">
            <div>
              <p className="step">The same picture for all {int(s.n)} tokens</p>
              <h2 id="curve-heading">When does the buying rush happen?</h2>
              <p className="meta" style={{ marginBottom: 0 }}>
                {s.event_curve.peak_n > 0 ? (
                  <>
                    For <strong>{int(s.event_curve.peak_before)} of {int(s.event_curve.peak_n)}</strong> tokens, the busiest buying hour came <strong>before</strong> the
                    listing. The typical busiest hour was{' '}
                    <strong>{peakHour === 0 ? 'the listing hour itself' : `${Math.abs(peakHour)} hour${Math.abs(peakHour) === 1 ? '' : 's'} ${peakHour < 0 ? 'before' : 'after'} the listing`}</strong>.
                  </>
                ) : 'Buying wallets per hour for the typical token, from two days before the listing to two days after.'}
              </p>
            </div>
            <div className="seg" role="group" aria-label="How to scale the curve">
              <button aria-pressed={curveIndexed} onClick={() => setCurveIndexed(true)}>Compared with normal</button>
              <button aria-pressed={!curveIndexed} onClick={() => setCurveIndexed(false)}>Actual counts</button>
            </div>
          </div>
          <div className="chart-well">
            <EventCurveChart curve={s.event_curve} indexed={curveIndexed} height={260} />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            “Compared with normal” sets each token’s usual hourly buying in the day before the listing to 1, so a small token counts as much as a big one. The line is the typical token; the shaded band is where the middle half of tokens sit.
          </p>
          <Credit env={data} />
        </section>
      )}

      {/* 5 · Every token */}
      <section className="card" aria-labelledby="cohort-heading">
        <div className="card-header">
          <div>
            <p className="step">Check every token</p>
            <h2 id="cohort-heading">Every token, before and after</h2>
            <p className="meta" aria-live="polite" style={{ marginBottom: 0 }}>{denominator(metric, s, have.length, missing)}</p>
          </div>
        </div>

        <div className="toolbar">
          <div className="seg" role="group" aria-label="What to compare">
            {METRICS.map((m) => <button key={m.id} aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>{m.label}</button>)}
          </div>
          {(metric === 'buyers' || metric === 'volume') && (
            <div className="seg" role="group" aria-label="Scale">
              <button aria-pressed={log} onClick={() => setLog(true)}>Fit big and small tokens</button>
              <button aria-pressed={!log} onClick={() => setLog(false)}>True scale</button>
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
            <span><span className="sq" style={{ background: 'var(--violet)' }} />day before the listing</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />day after the listing</span>
            <span>one row per token · click a row to open it</span>
          </div>
        )}

        <div className="chart-well">
          <DotPlot points={pts} metric={metric} log={log} onPick={go} />
        </div>

        <details>
          <summary>Show these numbers as a table</summary>
          <ScrollTable label="Per-token before and after table">
            <table>
              <thead>
                <tr>
                  <th>Token</th><th>Token address</th><th className="num">Buyers before</th><th className="num">Buyers after</th>
                  <th className="num">Change</th><th className="num">New buyers who came back</th><th className="num">Price</th>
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
          </ScrollTable>
        </details>
        <Credit env={data} />
      </section>

      {/* 6 · Should you trust it? */}
      <p className="step" style={{ marginTop: 28 }}>Three checks before you trust this</p>
      <div className="row-3">
        <section className="card">
          <div>
            <h3>Did new buyers come back?</h3>
            {s.repeat.tokens ? (
              <>
                <div className="kpi-value" style={{ fontSize: 30, fontWeight: 800, color: 'var(--ink)', marginBottom: 8 }}>
                  {pct(s.repeat.pooled.rate, 1)}
                </div>
                <p style={{ marginTop: 0 }}>
                  <strong>{int(s.repeat.pooled.appeared)}</strong> wallets bought a token on listing day without having bought it the day before. <strong>{int(s.repeat.pooled.returned)}</strong> of
                  them bought it again the next day. For the typical token the share is <strong>{pct(s.repeat.median_rate, 1)}</strong> ({int(s.repeat.tokens)} tokens).
                </p>
              </>
            ) : <p className="muted">No token has a full second day of data yet.</p>}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>“New” means the wallet did not buy the day before; it may have bought earlier. A wallet that bought two tokens is counted once for each. Buying again is not the same as still holding.</p>
        </section>

        <section className="card">
          <div>
            <h3>Was listing day unusual?</h3>
            {s.timing.reason ? <p className="muted">Too few tokens have enough earlier data to run this check.</p> : (
              <>
                <div style={{ display: 'flex', gap: 18, marginBottom: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div className="small muted">At the listing</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink)' }}>{signed(s.timing.median_actual, 1)}</div>
                  </div>
                  <div>
                    <div className="small muted">Three days earlier</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--muted)' }}>{signed(s.timing.median_shifted, 1)}</div>
                  </div>
                </div>
                <p style={{ marginTop: 0 }}>
                  We ran the same count on the same {int(s.timing.n)} tokens three days earlier, on an ordinary day. The typical change then
                  was <strong>{signed(s.timing.median_shifted, 1)}</strong> buying wallets, against <strong>{signed(s.timing.median_actual, 1)}</strong> at
                  the listing. The change at the listing was bigger for {int(s.timing.actual_larger)} of {int(s.timing.n)} tokens.
                </p>
              </>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>If an ordinary day looked the same, listing day would not be special. This is a sanity check, not proof that the listing caused anything.</p>
        </section>

        <section className="card">
          <div>
            <h3>Which tokens were counted?</h3>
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
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>{s.coverage.note} Every token we left out is listed in the full report, with the reason.</p>
        </section>
      </div>

      {/* 7 · Other numbers, then where to go next */}
      <section className="card">
        <p className="step">Also measured</p>
        <ul style={{ margin: '0 0 4px', paddingLeft: 20 }}>
          <li>Dollars traded: the typical token changed by <strong>{s.volume.n ? usd(s.volume.median) : 'n/a'}</strong> between the two days ({int(s.volume.n)} tokens). More dollars traded does not mean more buyers.</li>
          <li>Price: the typical token moved <strong>{s.price.n ? signedPct(s.price.median) : 'n/a'}</strong> from the hour before the listing to a day later ({int(s.price.n)} tokens).</li>
          {s.selling?.exit_tokens > 0 && (
            <li>Selling: for the typical token, <strong>{pct(s.selling.median_exit_rate, 1)}</strong> of the wallets that bought the day before sold on listing day ({int(s.selling.exit_tokens)} tokens).</li>
          )}
        </ul>
      </section>

      <section className="card" aria-labelledby="next">
        <p className="step">Go further</p>
        <h2 id="next" style={{ marginTop: 0 }}>What to do next</h2>
        <div className="actions" style={{ marginBottom: 0 }}>
          <Link className="btn" to={fullReport}>Open the full report</Link>
          <Link className="btn ghost" to={`/guess/${data.publication_id}`}>Play the guessing game</Link>
          <Link className="btn ghost" to="/method">How we measured this</Link>
          <Link className="btn ghost" to="/history">Earlier studies</Link>
          <CiteDialog
            triggerLabel="Share, quote or download"
            title="Share, quote or download this study"
            plainCitation={`Listed (${day(data.as_of)}). "${s.headline}" ${s.subhead} ${s.n} Solana tokens; Data by CoinGecko API.${data.digest ? ` Fingerprint (SHA-256): ${data.digest.slice(0, 16)}.` : ''} ${location.origin}/study/${data.publication_id}`}
            markdownCitation={`> **${s.headline}** ${s.subhead} ([Listed study, ${day(data.as_of)}](${location.origin}/study/${data.publication_id}), ${s.n} tokens, Data by CoinGecko API)`}
            embedUrl={`${location.origin}/embed/study/${data.publication_id}`}
            embedTitle={`Listed study: ${s.headline}`}
            exports={exportsList}
          />
        </div>
      </section>
    </>
  )
}

function ListingPreview({ hours }: { hours: { hour: number; median: number | null }[] }) {
  const scale = Math.max(1, ...hours.map(({ median }) => median ?? 0))
  return (
    <figure className="listing-preview">
      <figcaption>
        <strong>Activity around listing</strong>
        <span>Median buying wallets per hour</span>
      </figcaption>
      <div className="preview-chart" aria-hidden="true">
        <div className="preview-y"><span>{int(scale)}</span><span>0</span></div>
        <div className="preview-plot">
          <span className="preview-marker">Listed</span>
          <div className="preview-bars">
            {hours.map(({ hour, median }) => (
              <span key={hour} className={hour < 0 ? 'before' : 'after'} style={{ height: `${(median ?? 0) / scale * 100}%` }} />
            ))}
          </div>
          <div className="preview-x"><span>24h before</span><span>24h after</span></div>
        </div>
      </div>
      <a href="#hourly-activity" className="preview-link">Explore the hourly data <span aria-hidden="true">↓</span></a>
    </figure>
  )
}

function denominator(metric: Metric, s: any, have: number, missing: number) {
  const miss = missing ? ` ${missing} token${missing === 1 ? ' is' : 's are'} not drawn because this number is missing for ${missing === 1 ? 'it' : 'them'}.` : ''
  if (metric === 'buyers') return `How many different wallets bought each token the day before and the day after its listing. ${have} tokens: ${s.higher} had more, ${s.ties} the same, ${s.lower} fewer. Typical change: ${signed(s.median, 1)}.` + miss
  if (metric === 'mix') return `Each token’s buying wallets, split by whether they bought the day before, the day after, or both. Sorted by how many of the day-after buyers were new. ${have} tokens with at least one buyer after the listing; in ${s.turnover.majority_new} of them most buyers were new.` + miss
  if (metric === 'volume') return `Dollars traded in each token (buys and sells together; a trade routed through several pools can be counted more than once). ${have} tokens where every trade has a dollar value.` + miss
  if (metric === 'price') return `Price in the hour before the listing against the price a day later. ${have} tokens with at least three priced trades in both hours.` + miss
  if (metric === 'exits') return `Share of the wallets that bought the day before the listing and then sold during the day after. ${have} tokens with at least one earlier buyer.` + miss
  return `Share of new listing-day buyers that bought again the next day. ${have} tokens with a full second day and at least one new buyer.` + miss
}
