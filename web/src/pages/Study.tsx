import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { FILTER_KEYS, qs, type StudyView } from '../api/client'
import { day, int, pct, reason, shortMint, signed, stamp } from '../api/format'
import { DotPlot, Histogram } from '../components/Charts'
import { Credit, Delta, Loading, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
const CLASS_LABEL: Record<string, string> = { community: 'Community', protocol: 'Protocol', stable: 'Stablecoin', lending_receipt: 'Lending / staking receipt', tokenized_asset: 'Tokenized asset', wrapped: 'Wrapped', unknown: 'Unclassified' }

function explain(f: any): string[] {
  const out: string[] = []
  const cls = f.class.join(',')
  if (cls !== 'community,protocol') out.push(`Token classes changed to: ${f.class.map((c: string) => CLASS_LABEL[c]).join(', ')}.`)
  if (f.multi) out.push('Tokens that also exist on another chain are included.')
  if (f.min_before) out.push(`Only tokens with at least ${f.min_before} buying addresses in the day before are kept.`)
  if (f.drop5) out.push('The five tokens with the largest pre-event volume are removed.')
  if (f.roundtrips === 'drop') out.push('Transactions that both buy and sell the token are ignored.')
  if (f.dust) out.push(`Buys worth less than $${f.dust} (per transaction and sender) are ignored.`)
  if (f.short) out.push('Tokens whose oldest pool was under 24 hours old at listing are included.')
  if (f.from_day || f.until_day) out.push(`Activation dates limited to ${f.from_day ?? 'start'} up to (not including) ${f.until_day ?? 'end'} UTC.`)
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
          <Link to="/">Listed</Link> <span>/</span> <span>Full report</span> <span>·</span> <span>Study dated {day(d.as_of)}</span>
        </p>
        <h1>{s.headline}</h1>
        <p className="dek">{s.subhead}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <span className="tag">Publication <span className="mint">{d.publication_id.slice(0, 8)}</span></span>
          <span className="tag">As of {stamp(d.as_of)}</span>
          <span className="tag">Expires {stamp(d.expires)}</span>
          <span className="tag">Algorithm {d.version}</span>
        </div>
      </section>

      <section className="card" aria-labelledby="filt">
        <div className="card-header">
          <div>
            <h2 id="filt">Challenge the sample</h2>
            <p className="small muted" style={{ margin: 0 }}>Toggle any rule below and watch N, the median, and exports recompute immediately. The URL captures your exact report.</p>
          </div>
          {!s.is_default && <span className="tag info">Custom filter active</span>}
        </div>

        <div className="filters">
          <fieldset>
            <legend>Token class</legend>
            {d.filter_options.class.map((c: string) => (
              <label key={c}>
                <input type="checkbox" checked={ui.class.includes(c)} onChange={() => toggleClass(c)} />
                <span>{CLASS_LABEL[c]}</span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Sample rules</legend>
            <label>
              <input type="checkbox" checked={!!ui.multi} onChange={(e) => set('multi', e.target.checked ? '1' : null)} />
              <span>Include multi-chain tokens</span>
            </label>
            <label>
              <input type="checkbox" checked={!!ui.drop5} onChange={(e) => set('drop5', e.target.checked ? '1' : null)} />
              <span>Remove the five biggest by pre-event volume</span>
            </label>
            <label className="field-stack">
              <span className="small muted">Minimum prior buying addresses</span>
              <select value={ui.min_before} onChange={(e) => set('min_before', e.target.value === '0' ? null : e.target.value)}>
                {[0, 5, 20].map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </fieldset>

          <fieldset>
            <legend>Counting rules</legend>
            <label>
              <input type="checkbox" checked={ui.roundtrips === 'drop'} onChange={(e) => set('roundtrips', e.target.checked ? 'drop' : null)} />
              <span>Drop round-trip transactions</span>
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
            <legend>Activation dates (UTC)</legend>
            <label className="field-stack" style={{ marginTop: 0 }}>
              <span className="small muted">From</span>
              <input type="date" value={ui.from_day ?? ''} onChange={(e) => set('from_day', e.target.value)} />
            </label>
            <label className="field-stack">
              <span className="small muted">Until</span>
              <input type="date" value={ui.until_day ?? ''} onChange={(e) => set('until_day', e.target.value)} />
            </label>
            <div style={{ marginTop: 10 }}>
              <button type="button" className="link small" onClick={() => setSp(new URLSearchParams({ week: '1' }), { replace: true })}>Latest complete week</button>
            </div>
          </fieldset>
        </div>

        <div className="change" aria-live="polite">
          {s.is_default ? <>This is the public default sample: <strong>N = {int(s.n)}</strong> tokens.</> : (
            <>
              <strong>Edited sample.</strong> N went from <strong>{int(base.n)}</strong> to <strong>{int(s.n)}</strong> tokens; the median change went from{' '}
              <strong>{signed(base.median, 1)}</strong> to <strong>{signed(s.median, 1)}</strong> ({s.higher} higher, {s.ties} unchanged, {s.lower} lower).
              {week && <> Showing activations from {f.from_day} up to {f.until_day}{d.weekly.partial_coverage ? ' (partial coverage: the inventory starts later than this week)' : ''}.</>}
              <ul>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </>
          )}
          {Object.values(s.notes ?? {}).map((n: any) => <div key={n} className="small muted" style={{ marginTop: 4 }}>Note: {n}.</div>)}
        </div>
        <span className="sr" role="status">{announce}</span>

        <div className="actions" style={{ marginBottom: 0 }}>
          <button className="ghost" disabled={s.is_default} onClick={() => setSp(new URLSearchParams(), { replace: true })}>Reset to the public default</button>
          <button className="ghost" onClick={() => navigator.clipboard?.writeText(location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400) })}>
            {copied ? 'Link copied' : 'Copy link to this exact report'}
          </button>
          <a className="btn ghost" href={`/api/v1/studies/${id}/summary.csv${exportQ}`}>Download CSV</a>
          <a className="btn ghost" href={`/api/v1/studies/${id}/card.png${exportQ}`} target="_blank" rel="noopener">Share card (PNG)</a>
        </div>
      </section>

      <div className="row">
        <div className="stat accent">
          <div className="v"><Delta v={s.median} /></div>
          <div className="l">median change in distinct buying addresses per token (N={int(s.n)})</div>
        </div>
        <div className="stat">
          <div className="v">{s.middle50 ? `${signed(s.middle50[0], 1)} to ${signed(s.middle50[1], 1)}` : 'n/a'}</div>
          <div className="l">middle 50% of tokens</div>
        </div>
        <div className="stat">
          <div className="v">{s.ci95 ? `${signed(s.ci95[0], 1)} to ${signed(s.ci95[1], 1)}` : 'not shown'}</div>
          <div className="l">{s.ci95 ? `95% cluster-bootstrap interval for the median (${s.clusters} clusters, 2,000 draws)` : s.interval_reason === 'small_sample' ? 'interval needs at least 20 tokens' : s.interval_reason === 'too_few_clusters' ? 'interval needs at least 10 issuer clusters' : 'no interval'}</div>
        </div>
        <div className="stat">
          <div className="v">{s.leave_one_out ? `${signed(s.leave_one_out[0], 1)} to ${signed(s.leave_one_out[1], 1)}` : 'n/a'}</div>
          <div className="l">median range leaving one token out{s.sign_flips ? ' · the sign depends on a single token' : ''}</div>
        </div>
      </div>

      {s.ci95 && (
        <p className="small muted">
          The interval describes sample variability only. It cannot correct selection or measurement bias, and an interval that spans zero does not prove “no change”.
          {s.date_cluster_ci95 ? ` Clustering by activation date instead gives ${signed(s.date_cluster_ci95[0], 1)} to ${signed(s.date_cluster_ci95[1], 1)}.` : ''}
        </p>
      )}
      {s.turnover.tokens > 0 && <p className="meta">Buyer turnover: for <strong>{int(s.turnover.decliners_majority_new)}</strong> of the {int(s.turnover.decliners)} tokens with fewer buying addresses after the listing, most day-after addresses had not bought the day before. Median new share across {int(s.turnover.tokens)} tokens: <strong>{pct(s.turnover.median_new_share)}</strong>. “New” means absent in the prior 24 hours.</p>}
      {s.pct.n > 0 && (
        <p className="meta">
          In percentage terms the median token changed by <strong>{signed(s.pct.median * 100, 0)}%</strong> (N={s.pct.n} with a non-zero baseline; {s.pct.zero_baseline} token{s.pct.zero_baseline === 1 ? '' : 's'} started from zero and {s.pct.zero_baseline === 1 ? 'has' : 'have'} no percentage).
        </p>
      )}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Distribution</h2>
        <div className="chart-well">
          {s.n ? <Histogram points={s.points} /> : <p className="muted">No token is in this sample. The coverage funnel below shows why.</p>}
        </div>
        {s.n > 0 && (
          <>
            <h2>Before and after, per token</h2>
            <div className="legend">
              <span><span className="sq" style={{ background: 'var(--violet)' }} />day before activation</span>
              <span><span className="dot" style={{ background: 'var(--green)' }} />day after activation</span>
              <span>click any row to inspect the token</span>
            </div>
            <div className="chart-well">
              <DotPlot points={s.points} metric="buyers" log onPick={(eid) => { location.href = `/study/${id}/event/${eid}` }} />
            </div>
          </>
        )}
        <Credit env={d} extra={s.is_default ? undefined : 'edited sample'} />
      </section>

      <div className="row-3">
        <section className="card">
          <div>
            <h3>Timing check (same tokens, 72 hours earlier)</h3>
            {s.timing.n === 0 ? <p className="muted">No token has both periods complete.</p> : (
              <table className="kv-table"><tbody>
                <tr><td>Tokens eligible for both periods</td><td className="num"><strong>{int(s.timing.n)}</strong></td></tr>
                <tr><td>Median change at the real activation</td><td className="num"><strong>{signed(s.timing.median_actual, 1)}</strong></td></tr>
                <tr><td>Median change at the shifted time</td><td className="num"><strong>{signed(s.timing.median_shifted, 1)}</strong></td></tr>
                <tr><td>Median of (real − shifted) per token</td><td className="num"><strong>{signed(s.timing.median_difference, 1)}</strong></td></tr>
                <tr><td>Tokens where the real change was larger</td><td className="num"><strong>{int(s.timing.actual_larger)} of {int(s.timing.n)}</strong></td></tr>
              </tbody></table>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>Windows [T−96h, T−72h) and [T−72h, T−48h) never overlap the real before/after windows.</p>
        </section>

        <section className="card">
          <div>
            <h3>Later-listed peers</h3>
            {s.comparison.reason ? <p className="muted">{s.comparison.reason === 'variant_not_supported' ? 'Peer outcomes are computed for the default counting rules only.' : `Too few events have at least two valid matched peers (${s.comparison.matched_n} so far). The timing check is the available comparison.`}</p> : (
              <table className="kv-table"><tbody>
                <tr><td>Events with ≥ 2 matched peers</td><td className="num"><strong>{int(s.comparison.matched_n)}</strong></td></tr>
                <tr><td>Median raw change, those events</td><td className="num"><strong>{signed(s.comparison.raw_median_matched, 1)}</strong></td></tr>
                <tr><td>Median change minus peers’ median</td><td className="num"><strong>{signed(s.comparison.adjusted_median, 1)}</strong></td></tr>
                <tr><td>Distinct peers · most reuse</td><td className="num"><strong>{int(s.comparison.distinct_peers)} · {int(s.comparison.peer_reuse_max)}×</strong></td></tr>
              </tbody></table>
            )}
          </div>
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>Peers are tokens that CoinGecko activated later, matched on pre-event age, volume, buyers and price move, then measured over the same hours. They are selected on eventually being listed. No causal conclusion.</p>
        </section>

        <section className="card">
          <div>
            <h3>Coverage funnel</h3>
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
              Sensitivity: treating {s.sensitivity.empty_post_as_zero.added} token(s) with no reported trades after activation as zero buyers gives a median of {signed(s.sensitivity.empty_post_as_zero.median, 1)} (N={s.sensitivity.empty_post_as_zero.n}).
            </p>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="register-heading">
        <div className="card-header">
          <div>
            <h2 id="register-heading">Every activation in the snapshot</h2>
            <p className="small muted" style={{ margin: 0 }}>Search narrows this table only; it never changes the study. Tickers are not unique: two rows with the same ticker are different mints.</p>
          </div>
        </div>

        <div className="toolbar">
          <div className="seg" role="group" aria-label="Rows">
            {(['eligible', 'excluded', 'all'] as const).map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
                {t === 'eligible' ? `In the sample (${s.n})` : t === 'excluded' ? `Excluded (${s.funnel[0].count - s.n})` : 'All'}
              </button>
            ))}
          </div>
          <div className="search-wrap">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <label className="sr" htmlFor="q">Search coin ID, ticker or mint</label>
            <input id="q" type="search" placeholder="Search ticker, name or mint" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {events.error ? <Problem error={events.error} retry={events.retry} /> : !events.data ? <Loading what="the register" /> : (
          <div className="tablewrap" tabIndex={0} role="region" aria-label="Activations snapshot register">
            <table>
              <thead>
                <tr>
                  <th>Token</th><th>Mint</th><th>Activated (UTC)</th><th>Class</th>
                  <th className="num">Before</th><th className="num">After</th><th className="num">Change</th><th>Status</th>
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
                    <td>{e.included ? <span className="tag ok">in sample</span> : <span className="tag warn">{reason(e.reason)}</span>}</td>
                  </tr>
                ))}
                {!events.data.events.length && <tr><td colSpan={8} className="muted">No rows match.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {Object.keys(s.reasons).length > 0 && (
          <details>
            <summary>Why rows were excluded ({s.funnel[0].count - s.n})</summary>
            <ul className="funnel" style={{ maxWidth: 540 }}>
              {Object.entries(s.reasons).map(([k, v]) => (
                <li key={k}><span>{reason(k)}</span><strong>{int(v as number)}</strong></li>
              ))}
            </ul>
          </details>
        )}

        <p className="meta" style={{ marginBottom: 0 }}>
          Repeat buying: {s.repeat.tokens ? <>{int(s.repeat.pooled.returned)} of {int(s.repeat.pooled.appeared)} address–token pairs ({pct(s.repeat.pooled.rate, 1)}); median token {pct(s.repeat.median_rate, 1)} across {s.repeat.tokens} tokens.</> : 'not available yet.'}{' '}
          <Link to="/method#repeat">Formula</Link>
        </p>
      </section>
    </>
  )
}
