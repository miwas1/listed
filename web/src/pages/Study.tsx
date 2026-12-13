import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { FILTER_KEYS, qs, type StudyView } from '../api/client'
import { day, int, pct, reason, shortMint, signed, signedPct, stamp } from '../api/format'
import { DotPlot, EventCurveChart, Histogram, RetentionCurveChart } from '../components/Charts'
import { CiteDialog } from '../components/CiteDialog'
import { Credit, Delta, Loading, Problem, ScrollTable, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
const CLASS_LABEL: Record<string, string> = { community: 'Community', protocol: 'Protocol', stable: 'Stablecoin', lending_receipt: 'Lending / staking receipt', tokenized_asset: 'Tokenized asset', wrapped: 'Wrapped', unknown: 'Type not known' }

function explain(f: any): string[] {
  const out: string[] = []
  const cls = f.class.join(',')
  if (cls !== 'community,protocol') out.push(`Token types changed to: ${f.class.map((c: string) => CLASS_LABEL[c]).join(', ')}.`)
  if (f.multi) out.push('Tokens that also exist on another blockchain are included.')
  if (f.min_before) out.push(`Only tokens with at least ${f.min_before} buying wallets the day before are kept.`)
  if (f.drop5) out.push('The five most-traded tokens (by dollars traded before the listing) are removed.')
  if (f.roundtrips === 'drop') out.push('Trades that buy and sell the token at once are ignored.')
  if (f.dust) out.push(`Buys worth less than $${f.dust} are ignored.`)
  if (f.short) out.push('Tokens that started trading less than a day before listing are included.')
  if (f.from_day || f.until_day) out.push(`Listing dates limited to ${f.from_day ?? 'start'} up to (not including) ${f.until_day ?? 'end'} UTC.`)
  return out
}

export default function Study() {
  const { id } = useParams()
  const [sp, setSp] = useSearchParams()
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.filter((k) => sp.get(k) !== null).map((k) => [k, sp.get(k)!])), [sp])
  const week = sp.get('week') === '1'
  const q = week ? '?week=1' : qs(filters)
  const study = useApi<StudyView>(`/studies/${id}${q}`)
  const [tab, setTab] = useState<'eligible' | 'excluded' | 'all'>('eligible')
  const [groupDim, setGroupDim] = useState<'by_class' | 'by_pool_age' | 'by_prior_buyers'>('by_class')
  const [curveIndexed, setCurveIndexed] = useState(true)
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const events = useApi<any>(`/studies/${id}/events${qs({ ...(week ? {} : filters), tab, q: term, limit: 200 })}`)
  const prevN = useRef<number | null>(null)
  const [announce, setAnnounce] = useState('')
  const [copied, setCopied] = useState(false)
  const s = study.data?.summary
  useEffect(() => {
    if (!s) return
    if (prevN.current !== null && prevN.current !== s.n) setAnnounce(`Sample changed from ${prevN.current} to ${s.n} tokens.`)
    prevN.current = s.n
  }, [s])
  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 250); return () => clearTimeout(t) }, [search])
  if (study.error) return <Problem error={study.error} retry={study.retry} />
  if (!study.data) return <Loading />
  const d = study.data
  const f = s.filters
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp)
    n.delete('week')
    if (v === null || v === '') n.delete(k); else n.set(k, v)
    setSp(n, { replace: true })
  }
  const toggleClass = (c: string) => {
    const cur = new Set<string>(ui.class)
    if (cur.has(c)) cur.delete(c); else cur.add(c)
    if (cur.size) set('class', [...cur].sort().join(','))
  }
  const notes = explain(f)
  // exports always carry the exact sample on screen, including the weekly view
  const exportQ = week ? qs({ from_day: f.from_day, until_day: f.until_day }) : qs(filters)
  const ui = week ? f : { ...f, multi: sp.get('multi') === '1' ? 1 : 0, short: sp.get('short') === '1' ? 1 : 0, drop5: sp.get('drop5') === '1' ? 1 : 0, roundtrips: sp.get('roundtrips') ?? 'keep',
    min_before: Number(sp.get('min_before') ?? 0), dust: Number(sp.get('dust') ?? 0), class: sp.get('class')?.split(',') ?? ['community', 'protocol'],
    from_day: sp.get('from_day'), until_day: sp.get('until_day') }
  const base = d.baseline
  const funnelMax = Math.max(1, s.funnel?.[0]?.count ?? 1)

  return (
    <>
      <section className="hero-panel">
        <p className="kicker">
          <Link to="/">Listed</Link> <span>/</span> <span>Full report</span> <span>·</span> <span>Study of {day(d.as_of)}</span>
        </p>
        <h1>{s.headline}</h1>
        <p className="dek">{s.subhead}</p>
        <nav className="page-jump" aria-label="Report sections">
          <a className="btn" href="#filt">Change the rules <span aria-hidden="true">↓</span></a>
          <a className="btn ghost" href="#register-heading">Browse tokens <span aria-hidden="true">↓</span></a>
          <a className="btn ghost" href="#about-heading">Download or share <span aria-hidden="true">↓</span></a>
        </nav>
      </section>

      <p className="step" style={{ marginTop: 26 }}>The result in numbers</p>

      <div className="row">
        <div className="stat accent">
          <div className="v"><Delta v={s.median} /></div>
          <div className="l">change in buying wallets for the typical token (the median of {int(s.n)} tokens)</div>
        </div>
        <div className="stat">
          <div className="v">{s.middle50 ? `${signed(s.middle50[0], 1)} to ${signed(s.middle50[1], 1)}` : 'n/a'}</div>
          <div className="l">range covering the middle half of tokens</div>
        </div>
        <div className="stat">
          <div className="v">{s.ci95 ? `${signed(s.ci95[0], 1)} to ${signed(s.ci95[1], 1)}` : 'not shown'}</div>
          <div className="l">{s.ci95 ? `margin of error for the typical change (95% range, from 2,000 resamples of ${s.clusters} token groups)` : s.interval_reason === 'small_sample' ? 'a margin of error needs at least 20 tokens' : s.interval_reason === 'too_few_clusters' ? 'a margin of error needs at least 10 separate token issuers' : 'no margin of error'}</div>
        </div>
        <div className="stat">
          <div className="v">{s.leave_one_out ? `${signed(s.leave_one_out[0], 1)} to ${signed(s.leave_one_out[1], 1)}` : 'n/a'}</div>
          <div className="l">typical change if any one token is removed{s.sign_flips ? ' · one token alone can flip the direction' : ''}</div>
        </div>
      </div>

      {s.ci95 && (
        <p className="small muted">
          The margin of error only covers the luck of which tokens happened to be in the sample. It cannot fix a biased sample or a flawed measure, and a range that includes zero does not prove nothing changed.
          {s.date_cluster_ci95 ? ` Grouping tokens by listing date instead gives ${signed(s.date_cluster_ci95[0], 1)} to ${signed(s.date_cluster_ci95[1], 1)}.` : ''}
        </p>
      )}
      {s.turnover.tokens > 0 && <p className="meta">New buyers: for <strong>{int(s.turnover.decliners_majority_new)}</strong> of the {int(s.turnover.decliners)} tokens with fewer buying wallets after the listing, most day-after buyers had not bought the day before. Typical share of new buyers across {int(s.turnover.tokens)} tokens: <strong>{pct(s.turnover.median_new_share)}</strong>. “New” means the wallet did not buy in the 24 hours before.</p>}
      {s.pct.n > 0 && (
        <p className="meta">
          In percentage terms the typical token changed by <strong>{signed(s.pct.median * 100, 0)}%</strong> ({s.pct.n} tokens that had buyers the day before; {s.pct.zero_baseline} token{s.pct.zero_baseline === 1 ? '' : 's'} started from zero, so no percentage can be worked out).
        </p>
      )}

      <section className="card" aria-labelledby="filt">
        <div className="card-header">
          <div>
            <p className="step">Now test it</p>
            <h2 id="filt">Change the rules</h2>
            <p className="small muted" style={{ margin: 0 }}>Switch any rule on or off. The token count, the typical change and the downloads update straight away, and the page address keeps your exact settings so you can share them.</p>
          </div>
        </div>

        <div className="filters">
          <fieldset>
            <legend>Token type</legend>
            {d.filter_options.class.map((c: string) => (
              <label key={c}>
                <input type="checkbox" checked={ui.class.includes(c)} onChange={() => toggleClass(c)} />
                <span>{CLASS_LABEL[c]}</span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Which tokens count</legend>
            <label>
              <input type="checkbox" checked={!!ui.multi} onChange={(e) => set('multi', e.target.checked ? '1' : null)} />
              <span>Include tokens that also exist on other blockchains</span>
            </label>
            <label>
              <input type="checkbox" checked={!!ui.short} onChange={(e) => set('short', e.target.checked ? '1' : null)} />
              <span>Include tokens that started trading less than a day before listing</span>
            </label>
            <label>
              <input type="checkbox" checked={!!ui.drop5} onChange={(e) => set('drop5', e.target.checked ? '1' : null)} />
              <span>Remove the five most-traded tokens</span>
            </label>
            <label className="field-stack">
              <span className="small muted">Minimum buying wallets the day before</span>
              <select value={ui.min_before} onChange={(e) => set('min_before', e.target.value === '0' ? null : e.target.value)}>
                {[0, 5, 20].map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </fieldset>

          <fieldset>
            <legend>How buyers are counted</legend>
            <label>
              <input type="checkbox" checked={ui.roundtrips === 'drop'} onChange={(e) => set('roundtrips', e.target.checked ? 'drop' : null)} />
              <span>Ignore trades that buy and sell at once</span>
            </label>
            <label className="field-stack">
              <span className="small muted">Ignore buys under</span>
              <select value={ui.dust} onChange={(e) => set('dust', e.target.value === '0' ? null : e.target.value)}>
                <option value={0}>no minimum</option>
                <option value={1}>$1</option>
                <option value={10}>$10</option>
              </select>
            </label>
          </fieldset>

          <fieldset>
            <legend>Listing dates (UTC)</legend>
            <label className="field-stack" style={{ marginTop: 0 }}>
              <span className="small muted">From</span>
              <input type="date" value={ui.from_day ?? ''} onChange={(e) => set('from_day', e.target.value)} />
            </label>
            <label className="field-stack">
              <span className="small muted">Until</span>
              <input type="date" value={ui.until_day ?? ''} onChange={(e) => set('until_day', e.target.value)} />
            </label>
            <div style={{ marginTop: 10 }}>
              <button type="button" className="link small" onClick={() => setSp(new URLSearchParams({ week: '1' }), { replace: true })}>Last full week</button>
            </div>
          </fieldset>
        </div>

        <div className="change" aria-live="polite">
          {s.is_default ? <>These are the standard rules: <strong>{int(s.n)}</strong> tokens count.</> : (
            <>
              <strong>Your rules are on.</strong> The sample went from <strong>{int(base.n)}</strong> to <strong>{int(s.n)}</strong> tokens, and the typical change went from{' '}
              <strong>{signed(base.median, 1)}</strong> to <strong>{signed(s.median, 1)}</strong> ({s.higher} more, {s.ties} the same, {s.lower} fewer).
              {week && <> Showing listings from {f.from_day} up to {f.until_day}{d.weekly.partial_coverage ? ' (our data starts part-way through this week)' : ''}.</>}
              <ul>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </>
          )}
          {Object.values(s.notes ?? {}).map((n: any) => <div key={n} className="small muted" style={{ marginTop: 4 }}>Note: {n}.</div>)}
        </div>
        <span className="sr" role="status">{announce}</span>

        <div className="actions" style={{ marginBottom: 0 }}>
          <button className="ghost" disabled={s.is_default && !sp.size} onClick={() => setSp(new URLSearchParams(), { replace: true })}>Back to the standard rules</button>
          <button className="ghost" onClick={() => navigator.clipboard?.writeText(location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400) })}>
            {copied ? 'Link copied' : 'Copy a link to these settings'}
          </button>
        </div>
      </section>

      <section className="card">
        <p className="step">The spread</p>
        <h2 style={{ marginTop: 0 }}>How much each token changed</h2>
        <div className="chart-well">
          {s.n ? <Histogram points={s.points} /> : <p className="muted">No token fits these rules. “Which tokens were counted?” below shows why.</p>}
        </div>
        {s.n > 0 && (
          <>
            <h2>Before and after, token by token</h2>
            <div className="legend">
              <span><span className="sq" style={{ background: 'var(--violet)' }} />day before the listing</span>
              <span><span className="dot" style={{ background: 'var(--green)' }} />day after the listing</span>
              <span>click a row to open the token</span>
            </div>
            <div className="chart-well">
              <DotPlot points={s.points} metric="buyers" log onPick={(eid) => { location.href = `/study/${id}/event/${eid}` }} />
            </div>
          </>
        )}
        <Credit env={d} extra={s.is_default ? undefined : 'your own rules'} />
      </section>

      {s.event_curve && s.n > 0 && (
        <section className="card">
          <div className="card-header">
            <div>
              <p className="step">Hour by hour</p>
              <h2 style={{ marginTop: 0 }}>When does the buying rush happen?</h2>
              <p className="small muted" style={{ margin: 0 }}>
                {s.event_curve.peak_n > 0 ? (
                  <>
                    The busiest buying hour came <strong>before the listing</strong> for{' '}
                    <strong>{int(s.event_curve.peak_before)} of {int(s.event_curve.peak_n)}</strong> tokens (typical busiest hour, counted from the listing:{' '}
                    <strong>{s.event_curve.peak_median_hour === 0 ? 'the listing hour' : `${Math.abs(s.event_curve.peak_median_hour)}h ${s.event_curve.peak_median_hour < 0 ? 'before' : 'after'}`}</strong>).
                  </>
                ) : 'Buying wallets per hour for the typical token, from two days before the listing to two days after. The shaded band is the middle half of tokens.'}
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
          <Credit env={d} extra={s.is_default ? undefined : 'your own rules'} />
        </section>
      )}

      <p className="step" style={{ marginTop: 28 }}>What buyers did next</p>

      <div className="row-3">
        <section className="card">
          <div>
            <h3>Did new buyers come back?</h3>
            {s.repeat.tokens > 0 ? (
              <>
                <div className="chart-well" style={{ marginTop: 8 }}>
                  <RetentionCurveChart repeat={s.repeat} height={200} />
                </div>
                <table className="kv-table"><tbody>
                  <tr><td>The next day ({int(s.repeat.tokens)} tokens)</td><td className="num"><strong>{pct(s.repeat.median_rate, 1)}</strong> typical token · {pct(s.repeat.pooled.rate, 1)} all wallets</td></tr>
                  <tr><td>A week later ({int(s.repeat.d7?.tokens ?? 0)} tokens)</td><td className="num">{s.repeat.d7?.tokens ? <><strong>{pct(s.repeat.d7.median_rate, 1)}</strong> typical token · {pct(s.repeat.d7.pooled?.rate, 1)} all wallets</> : <span className="muted">not enough time has passed</span>}</td></tr>
                  <tr><td>Two weeks later ({int(s.repeat.d14?.tokens ?? 0)} tokens)</td><td className="num">{s.repeat.d14?.tokens ? <><strong>{pct(s.repeat.d14.median_rate, 1)}</strong> typical token · {pct(s.repeat.d14.pooled?.rate, 1)} all wallets</> : <span className="muted">not enough time has passed</span>}</td></tr>
                </tbody></table>
              </>
            ) : <p className="muted">No token has a full second day of data yet.</p>}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>Follows the wallets that first bought on listing day and checks whether they bought again later. The first figure is for the typical token; the second adds all wallets together. Buying again is not the same as still holding.</p>
        </section>

        <section className="card">
          <div>
            <h3>Did earlier buyers sell?</h3>
            {s.selling?.tokens > 0 ? (
              <table className="kv-table"><tbody>
                <tr><td>Day-before buyers who sold on listing day, typical token ({int(s.selling.exit_tokens)} tokens)</td><td className="num"><strong>{pct(s.selling.median_exit_rate, 1)}</strong></td></tr>
                <tr><td>The same, all wallets together</td><td className="num"><strong>{pct(s.selling.pooled?.rate, 1)}</strong> ({int(s.selling.pooled?.exited)} / {int(s.selling.pooled?.pre_buyers)})</td></tr>
                <tr><td>Change in selling wallets, typical token</td><td className="num"><strong>{signed(s.selling.median_sellers_delta, 1)}</strong></td></tr>
                <tr><td>Tokens with more sellers after the listing</td><td className="num"><strong>{int(s.selling.sellers_higher)} of {int(s.selling.tokens)}</strong></td></tr>
              </tbody></table>
            ) : <p className="muted">No selling figures for this study.</p>}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>Counts wallets that bought the day before the listing and sold at least once on listing day. Selling once does not mean they sold everything.</p>
        </section>

        <section className="card">
          <div>
            <h3>Who did the buying, and where?</h3>
            <table className="kv-table"><tbody>
              <tr>
                <td>Buying dollars from the five biggest buyers, day before ({int(s.concentration?.before_n ?? 0)} tokens)</td>
                <td className="num"><strong>{pct(s.concentration?.before_median_top5, 1)}</strong></td>
              </tr>
              <tr>
                <td>Buying dollars from the five biggest buyers, day after ({int(s.concentration?.after_n ?? 0)} tokens)</td>
                <td className="num"><strong>{pct(s.concentration?.after_median_top5, 1)}</strong></td>
              </tr>
              <tr>
                <td>Change in number of holders across the listing ({int(s.holders?.n ?? 0)} tokens)</td>
                <td className="num"><strong>{s.holders?.n ? `${signed(s.holders.median, 0)} (${signedPct(s.holders.median_pct)})` : 'n/a'}</strong></td>
              </tr>
              {s.dex_summary?.length > 0 && (
                <tr>
                  <td>Busiest exchanges after the listing</td>
                  <td className="num small">{s.dex_summary.slice(0, 3).map((x: any) => `${x.dex} (${int(x.tokens)})`).join(', ')}</td>
                </tr>
              )}
            </tbody></table>
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>The five-biggest share needs at least five buyers and a dollar value on every buy. Holder counts come from a CoinGecko feature that is still in beta.</p>
        </section>
      </div>

      <p className="step" style={{ marginTop: 28 }}>Sanity checks</p>

      <div className="row-3">
        <section className="card">
          <div>
            <h3>Was listing day unusual?</h3>
            {s.timing.n === 0 ? <p className="muted">No token has enough earlier data for this check.</p> : (
              <table className="kv-table"><tbody>
                <tr><td>Tokens with data for both days</td><td className="num"><strong>{int(s.timing.n)}</strong></td></tr>
                <tr><td>Typical change at the listing</td><td className="num"><strong>{signed(s.timing.median_actual, 1)}</strong></td></tr>
                <tr><td>Typical change three days earlier</td><td className="num"><strong>{signed(s.timing.median_shifted, 1)}</strong></td></tr>
                <tr><td>Typical gap between the two, per token</td><td className="num"><strong>{signed(s.timing.median_difference, 1)}</strong></td></tr>
                <tr><td>Tokens where the listing change was bigger</td><td className="num"><strong>{int(s.timing.actual_larger)} of {int(s.timing.n)}</strong></td></tr>
              </tbody></table>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>We run the same count three days earlier, on an ordinary day. It uses the fourth and third days before the listing, so it never overlaps the days behind the main result.</p>
        </section>

        <section className="card">
          <div>
            <h3>Compared with similar tokens listed later</h3>
            {s.comparison.reason ? <p className="muted">{s.comparison.reason === 'variant_not_supported' ? 'This comparison only runs under the standard counting rules.' : `Too few tokens have at least two good matches (${s.comparison.matched_n} so far), so this comparison is not shown. Use the listing-day check instead.`}</p> : (
              <table className="kv-table"><tbody>
                <tr><td>Tokens with at least two matches</td><td className="num"><strong>{int(s.comparison.matched_n)}</strong></td></tr>
                <tr><td>Typical change for those tokens</td><td className="num"><strong>{signed(s.comparison.raw_median_matched, 1)}</strong></td></tr>
                <tr><td>Typical change after subtracting the matches’ change</td><td className="num"><strong>{signed(s.comparison.adjusted_median, 1)}</strong></td></tr>
                <tr><td>Different matches used · most times one was reused</td><td className="num"><strong>{int(s.comparison.distinct_peers)} · {int(s.comparison.peer_reuse_max)}×</strong></td></tr>
              </tbody></table>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>Matches are tokens CoinGecko listed later that looked alike beforehand (age, dollars traded, buyers, price move), measured over the same hours. All of them did get listed eventually, so this is not a fair test of cause.</p>
        </section>

        <section className="card">
          <div>
            <h3>Which tokens were counted?</h3>
            <ul className="funnel">
              {s.funnel.map((x: any) => (
                <li key={x.stage}>
                  <span className="funnel-bar" style={{ width: `${Math.max(4, Math.round((x.count / funnelMax) * 100))}%` }} aria-hidden="true" />
                  <span>{x.label}</span>
                  <strong>{int(x.count)}</strong>
                </li>
              ))}
            </ul>
          </div>
          {s.sensitivity.empty_post_as_zero.added > 0 && (
            <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>
              What if: counting the {s.sensitivity.empty_post_as_zero.added} token(s) with no reported trades after the listing as zero buyers would make the typical change {signed(s.sensitivity.empty_post_as_zero.median, 1)} ({s.sensitivity.empty_post_as_zero.n} tokens).
            </p>
          )}
        </section>
      </div>

      {s.subgroups && s.n > 0 && (
        <section className="card" aria-labelledby="subgroups-heading">
          <div className="card-header">
            <div>
              <p className="step">By kind of token</p>
              <h2 id="subgroups-heading" style={{ marginTop: 0 }}>Does it hold for different kinds of token?</h2>
              <p className="small muted" style={{ margin: 0 }}>The same result split three ways, using the rules you set above. Groups with fewer than five tokens are too small to conclude anything.</p>
            </div>
            <div className="seg" role="group" aria-label="How to group the tokens">
              <button aria-pressed={groupDim === 'by_class'} onClick={() => setGroupDim('by_class')}>By token type</button>
              <button aria-pressed={groupDim === 'by_pool_age'} onClick={() => setGroupDim('by_pool_age')}>By trading age</button>
              <button aria-pressed={groupDim === 'by_prior_buyers'} onClick={() => setGroupDim('by_prior_buyers')}>By size</button>
            </div>
          </div>
          <ScrollTable label="Results by token group" compact>
            <table>
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col" className="num">Tokens</th>
                  <th scope="col" className="num">More / fewer buyers</th>
                  <th scope="col" className="num">Typical change</th>
                  <th scope="col" className="num">Typical change (%)</th>
                  <th scope="col" className="num">Buyers who were new</th>
                  <th scope="col" className="num">Came back next day</th>
                  <th scope="col" className="num">Earlier buyers who sold</th>
                </tr>
              </thead>
              <tbody>
                {(s.subgroups[groupDim] ?? []).map((g: any) => (
                  <tr key={g.key}>
                    <th scope="row">
                      {g.label}
                      {g.n > 0 && g.n < 5 && <span className="tag warn" style={{ marginLeft: 8 }}>too few</span>}
                    </th>
                    <td className="num"><strong>{int(g.n)}</strong></td>
                    <td className="num">
                      {g.n > 0 ? <><span className="pos">{int(g.higher)}</span> / <span className="neg">{int(g.lower)}</span></> : <span className="muted">—</span>}
                    </td>
                    <td className="num">{g.n > 0 ? <Delta v={g.median_delta} /> : <span className="muted">n/a</span>}</td>
                    <td className="num">{signedPct(g.median_pct)}</td>
                    <td className="num">{pct(g.median_new_share, 1)}</td>
                    <td className="num">{pct(g.median_repeat, 1)}</td>
                    <td className="num">{pct(g.median_exit, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </section>
      )}

      <section className="card" aria-labelledby="register-heading">
        <div className="card-header">
          <div>
            <p className="step">The full list</p>
            <h2 id="register-heading">Every listing we looked at</h2>
            <p className="small muted" style={{ margin: 0 }}>Searching only narrows this table; it never changes the result. Two tokens can share a ticker, so check the token address.</p>
          </div>
        </div>

        <div className="toolbar">
          <div className="seg" role="group" aria-label="Rows">
            {(['eligible', 'excluded', 'all'] as const).map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
                {t === 'eligible' ? `Counted (${s.n})` : t === 'excluded' ? `Left out (${s.funnel[0].count - s.n})` : 'All'}
              </button>
            ))}
          </div>
          <div className="search-wrap">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <label className="sr" htmlFor="q">Search by coin ID, ticker or token address</label>
            <input id="q" type="search" placeholder="Search by ticker, name or token address" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {events.error ? <Problem error={events.error} retry={events.retry} /> : !events.data ? <Loading what="the list" /> : (
          <ScrollTable label="Token register table">
            <table>
              <thead>
                <tr>
                  <th>Token</th><th>Token address</th><th>Listed (UTC)</th><th>Type</th>
                  <th className="num">Buyers before</th><th className="num">Buyers after</th><th className="num">Change</th><th>Counted?</th>
                </tr>
              </thead>
              <tbody>
                {events.data.events.map((e: any) => (
                  <tr key={e.event_id}>
                    <td>
                      {e.mint ? <Link to={`/study/${id}/event/${e.event_id}`}><strong>{e.name}</strong></Link> : <strong>{e.name}</strong>}{' '}
                      <span className="ticker-badge">{e.symbol.toUpperCase()}</span>
                    </td>
                    <td className="mono-cell" title={e.mint ?? ''}>{shortMint(e.mint)}</td>
                    <td className="small">{stamp(e.t0)}</td>
                    <td className="small">{e.mint ? CLASS_LABEL[e.category] : ''}</td>
                    <td className="num">{int(e.before)}</td>
                    <td className="num">{int(e.after)}</td>
                    <td className="num"><Delta v={e.delta} /></td>
                    <td>{e.included ? <span className="tag ok">counted</span> : <span className="tag warn">{reason(e.reason)}</span>}</td>
                  </tr>
                ))}
                {!events.data.events.length && <tr><td colSpan={8} className="muted">No rows match.</td></tr>}
              </tbody>
            </table>
          </ScrollTable>
        )}

        {Object.keys(s.reasons).length > 0 && (
          <details>
            <summary>Why tokens were left out ({s.funnel[0].count - s.n})</summary>
            <ul className="funnel" style={{ maxWidth: 540 }}>
              {Object.entries(s.reasons).map(([k, v]) => (
                <li key={k}><span>{reason(k)}</span><strong>{int(v as number)}</strong></li>
              ))}
            </ul>
          </details>
        )}

      </section>

      <section className="card" aria-labelledby="about-heading">
        <p className="step">Take it with you</p>
        <h2 id="about-heading" style={{ marginTop: 0 }}>Download, share or quote this report</h2>
        <p className="small muted" style={{ marginTop: 0 }}>Downloads and links always match the rules you have set on this page.</p>
        <div className="actions">
          <a className="btn ghost" href={`/api/v1/studies/${id}/summary.csv${exportQ}`}>Download summary (CSV)</a>
          <a className="btn ghost" href={`/api/v1/studies/${id}/tokens.csv${exportQ}`}>One row per token (CSV)</a>
          <a className="btn ghost" href={`/api/v1/studies/${id}/card.png${exportQ}`} target="_blank" rel="noopener">Share image (PNG)</a>
          <CiteDialog
            triggerLabel="Quote or embed"
            title="Quote or embed this report"
            plainCitation={`Listed (${day(d.as_of)}). "${s.headline}" ${s.subhead} ${s.n} Solana tokens${s.is_default ? '' : ' (custom rules)'}; Data by CoinGecko API.${d.digest ? ` Fingerprint (SHA-256): ${d.digest.slice(0, 16)}.` : ''} ${location.origin}/study/${id}${exportQ}`}
            markdownCitation={`> **${s.headline}** ${s.subhead} ([Listed report, ${day(d.as_of)}](${location.origin}/study/${id}${exportQ}), ${s.n} tokens${s.is_default ? '' : ', custom rules'}, Data by CoinGecko API)`}
            embedUrl={`${location.origin}/embed/study/${id}${exportQ}`}
            embedTitle={`Listed report: ${s.headline}`}
            exports={[
              { label: 'Summary (CSV)', href: `/api/v1/studies/${id}/summary.csv${exportQ}` },
              { label: 'One row per token (CSV)', href: `/api/v1/studies/${id}/tokens.csv${exportQ}` },
              { label: 'Everything (JSON)', href: `/api/v1/studies/${id}/study.json${exportQ}` },
              { label: 'Share image (PNG)', href: `/api/v1/studies/${id}/card.png${exportQ}`, external: true },
            ]}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <span className="tag">Report ID <span className="mint">{d.publication_id.slice(0, 8)}</span></span>
          {d.digest && <span className="tag digest-pill" title={`A fingerprint of this report’s data (SHA-256). If the data changed, this would change: ${d.digest}`}>Fingerprint {d.digest.slice(0, 12)}…</span>}
          <span className="tag">Data as of {stamp(d.as_of)}</span>
          <span className="tag">Available until {stamp(d.expires)}</span>
          <span className="tag">Method version {d.version}</span>
        </div>
        <p className="meta" style={{ marginBottom: 0 }}>Want the exact formulas? <Link to="/method">See how we measured this</Link>.</p>
      </section>
    </>
  )
}
