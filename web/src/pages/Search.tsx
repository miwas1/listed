import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { Envelope, StudyView } from '../api/client'
import { int, pct, shortMint, stamp } from '../api/format'
import { verdict, type SearchView } from '../api/verdict'
import { Credit, Loading, Problem, useApi } from '../components/Shared'
import { TokenSearch } from '../components/TokenSearch'

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Search() {
  const [sp] = useSearchParams()
  const q = (sp.get('q') ?? '').trim()
  const latest = useApi<Envelope>('/studies/latest')
  const id = latest.data?.publication_id
  const study = useApi<StudyView>(id ? `/studies/${id}` : null)
  const res = useApi<SearchView>(id && q.length >= 2 ? `/studies/${id}/search?q=${encodeURIComponent(q)}&limit=50` : null)
  useEffect(() => { document.title = q ? `Listed · ${q}` : 'Listed · Look up a token' }, [q])
  if (latest.error) return <Problem error={latest.error} retry={latest.retry} />
  if (!id) return <Loading what="the study" />
  const s = study.data?.summary
  const pts: any[] = s?.points ?? []
  // three ready-made lookups, so an empty page still shows what the tool is for
  const examples = pts.length
    ? [
        { label: 'Biggest drop in buyers', p: [...pts].sort((a, b) => a.delta - b.delta)[0] },
        { label: 'Biggest rise in buyers', p: [...pts].sort((a, b) => b.delta - a.delta)[0] },
        { label: 'Most new buyers', p: [...pts].filter((p) => p.after > 0).sort((a, b) => b.appeared / b.after - a.appeared / a.after)[0] },
      ].filter((x) => x.p)
    : []

  return (
    <>
      <section className="hero-panel">
        <p className="kicker"><Link to="/">Listed</Link> <span>/</span> <span>Look up a token</span></p>
        <h1>Did the rush come before the listing?</h1>
        <p className="dek">
          Look up any Solana token CoinGecko listed recently. You get the study’s answer for that one token: when its busiest buying hour was, and how many
          wallets bought it the day before and the day after.
        </p>
        <TokenSearch studyId={id} variant="page" initial={q} autoFocus={!q} />
        {s?.event_curve?.peak_n > 0 && (
          <p className="meta" style={{ marginBottom: 0 }}>
            Across the whole study, the busiest buying hour came before the listing for <strong>{int(s.event_curve.peak_before)} of {int(s.event_curve.peak_n)}</strong> tokens.{' '}
            <Link to="/">See the study</Link>
          </p>
        )}
      </section>

      {!q && examples.length > 0 && (
        <section className="card">
          <p className="step">Or start with one of these</p>
          <div className="actions" style={{ margin: 0 }}>
            {examples.map((x) => (
              <Link key={x.label} className="btn ghost" to={`/study/${id}/event/${x.p.event_id}`}>{x.label}: {x.p.symbol.toUpperCase()}</Link>
            ))}
          </div>
        </section>
      )}

      {q.length === 1 && <div className="notice small" role="status">Type at least two characters.</div>}
      {res.error && <Problem error={res.error} retry={res.retry} />}
      {q.length >= 2 && !res.data && !res.error && <Loading what="matching tokens" />}

      {res.data && res.data.total === 0 && (
        <div className="notice" role="status">
          <strong>No token matches “{q}”.</strong> We searched the {int(res.data.searched)} coins CoinGecko added most recently. A token listed before that, or not
          yet listed on CoinGecko, will not be here. Check the spelling, or paste the token’s full Solana address.
        </div>
      )}

      {res.data && res.data.total > 0 && (
        <section className="card" aria-labelledby="results-heading">
          <p className="step">{int(res.data.total)} match{res.data.total === 1 ? '' : 'es'} for “{q}”</p>
          <h2 id="results-heading" style={{ marginTop: 0 }}>
            {res.data.measured === 0
              ? 'None of these could be measured hour by hour'
              : `The rush came before the listing for ${int(res.data.rush_before)} of ${int(res.data.measured)}`}
          </h2>
          {res.data.total > res.data.measured && res.data.measured > 0 && (
            <p className="small muted" style={{ marginTop: 0 }}>{int(res.data.total - res.data.measured)} more could not be measured hour by hour; each one says why.</p>
          )}
          <ul className="search-results">
            {res.data.results.map((r) => {
              const v = verdict(r)
              const inner = (
                <>
                  <div className="sr-head">
                    <span><strong>{r.name}</strong> <span className="ticker-badge">{r.symbol.toUpperCase()}</span></span>
                    <span className={`ts-verdict ${v.tone}`}>{v.title}</span>
                  </div>
                  <p className="sr-detail">{v.detail}</p>
                  <p className="small muted" style={{ margin: 0 }}>
                    {r.mint ? <>Token address <span className="mint">{shortMint(r.mint)}</span> · </> : null}listed on CoinGecko {stamp(r.t0)}
                    {r.new_share !== null ? <> · {pct(r.new_share)} of day-after buyers were new</> : null}
                    {r.included ? <> · counted in the study</> : null}
                  </p>
                </>
              )
              return (
                <li key={r.event_id}>
                  {r.mint ? <Link className="sr-card" to={`/study/${id}/event/${r.event_id}`}>{inner}</Link> : <div className="sr-card">{inner}</div>}
                </li>
              )
            })}
          </ul>
          {res.data.total > res.data.results.length && <p className="small muted">Showing the first {res.data.results.length}. Type more to narrow it down.</p>}
          <p className="small muted" style={{ marginBottom: 0 }}>
            Two tokens can share a ticker, so check the address. “Rush” means the single busiest hour for buying wallets within a day either side of the listing.
            It says when buying peaked, not what caused it.
          </p>
          <Credit env={latest.data} />
        </section>
      )}
    </>
  )
}
