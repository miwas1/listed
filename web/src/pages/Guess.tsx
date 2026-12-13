import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { get, type Envelope } from '../api/client'
import { int, stamp } from '../api/format'
import { Credit, Loading, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Guess() {
  const params = useParams()
  const latest = useApi<Envelope>(params.id ? null : '/studies/latest')
  const id = params.id ?? latest.data?.publication_id
  const [skip, setSkip] = useState(0)
  const g = useApi<any>(id ? `/studies/${id}/guess?skip=${skip}` : null)
  const [pick, setPick] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [rev, setRev] = useState<any>(null)
  const [err, setErr] = useState<any>(null)
  useEffect(() => { setPick(null); setHover(null); setRev(null) }, [skip, id])
  if (latest.error) return <Problem error={latest.error} retry={latest.retry} />
  if (g.error) return <Problem error={g.error} retry={g.retry} />
  if (err) return <Problem error={err} />
  if (!g.data) return <Loading what="a chart" />
  if (!g.data.available)
    return (
      <section className="hero-panel" style={{ textAlign: 'center', paddingBlock: 48 }}>
        <p className="kicker" style={{ justifyContent: 'center' }}><span className="kicker-pill">Guess the listing</span></p>
        <h1 style={{ fontSize: 'clamp(24px, 3vw, 34px)' }}>No fully covered token yet.</h1>
        <p className="dek" style={{ marginInline: 'auto' }}>
          The guessing chart needs 48 hours on each side of an activation with every window complete. Check back once the collector finishes a full 96-hour cycle.
        </p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <Link className="btn" to="/">See the study</Link>
        </div>
      </section>
    )
  const bins: number[] = g.data.bins
  const max = Math.max(1, ...bins)
  const reveal = () => pick !== null && get(`/studies/${id}/guess/${g.data.challenge_id}/reveal?hour=${pick}`).then(setRev).catch(setErr)
  const key = (e: React.KeyboardEvent) => {
    if (rev) return
    if (e.key === 'ArrowRight') { setPick((p) => Math.min(47, (p ?? 23) + 1)); e.preventDefault() }
    if (e.key === 'ArrowLeft') { setPick((p) => Math.max(0, (p ?? 24) - 1)); e.preventDefault() }
    if (e.key === 'Enter' && pick !== null) { reveal(); e.preventDefault() }
  }
  const activeIdx = hover ?? pick

  return (
    <>
      <p className="kicker"><span className="kicker-pill">Interactive challenge · blind chart</span></p>
      <h1>Where on this chart did CoinGecko list the token?</h1>
      <p className="dek">Each bar is one hour of distinct buying addresses for a real Solana token, with its name and dates hidden. Pick the hour you think the listing happened, then reveal.</p>

      <section className="guess-stage">
        <div className="guess-hud">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {rev ? (
              <>
                <span className="tag ok">Revealed: {rev.name} ({rev.symbol.toUpperCase()})</span>
                <span className={`tag ${rev.error_hours === 0 ? 'ok' : rev.error_hours <= 3 ? 'info' : 'warn'}`}>
                  {rev.error_hours === 0 ? 'Spot on!' : `${rev.error_hours} hour${rev.error_hours === 1 ? '' : 's'} off`}
                </span>
              </>
            ) : activeIdx !== null ? (
              <span className="tag info">Hour {activeIdx + 1} of 48 · {int(bins[activeIdx])} buying addresses</span>
            ) : (
              <span className="tag">Click any bar or use ← / → keys</span>
            )}
          </div>
          <span className="small muted">Peak: <strong>{int(max)}</strong> buyers/hr · {g.data.total} token{g.data.total === 1 ? '' : 's'} in pool</span>
        </div>

        <div className="guess-arena">
          <div
            className="guess"
            role="group"
            aria-label="48 hourly bars. Use left and right arrow keys to choose an hour, Enter to reveal."
            tabIndex={0}
            onKeyDown={key}
            onMouseLeave={() => setHover(null)}
          >
            {bins.map((v, i) => {
              const cls = rev
                ? i === rev.actual_slot
                  ? 'actual'
                  : (i < rev.actual_slot ? 'pre' : 'post') + (i === rev.guess ? ' picked-miss' : '')
                : ''
              return (
                <button
                  key={i}
                  tabIndex={-1}
                  aria-pressed={pick === i}
                  aria-label={`Hour ${i + 1} of 48: ${v} buying addresses${rev && rev.actual_slot === i ? ', actual activation' : ''}`}
                  className={cls}
                  style={{ height: `${Math.max(3, (v / max) * 100)}%` }}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => !rev && setPick(i)}
                />
              )
            })}
          </div>
          <div className="axis">
            <span>hour 1</span>
            <span>{rev ? `▲ activation at hour ${rev.actual_slot + 1}` : '48-hour window (time →)'}</span>
            <span>hour 48</span>
          </div>
        </div>

        {rev && (
          <div className="legend" style={{ marginTop: 12 }}>
            <span><span className="dot" style={{ background: 'var(--violet)' }} />before activation</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />after activation (outlined bar = activation hour)</span>
            {rev.guess !== rev.actual_slot && <span><span className="dot" style={{ background: 'var(--amber)' }} />dashed bar = your pick (hour {rev.guess + 1})</span>}
          </div>
        )}

        <div className={`guess-result ${rev ? 'revealed' : ''}`} aria-live="polite">
          {rev ? (
            <>
              The activation was at <strong>hour {rev.actual_slot + 1}</strong> ({stamp(rev.t0)}). You picked hour {rev.guess + 1}:{' '}
              <strong>{rev.error_hours === 0 ? 'exactly right' : `${rev.error_hours} hour${rev.error_hours === 1 ? '' : 's'} off`}</strong>.
              {' '}This was <strong>{rev.name}</strong> ({rev.symbol.toUpperCase()}). The marked bar sits where violet (before) turns green (after).
            </>
          ) : pick === null ? (
            'No hour selected. Click a bar, or focus the chart and use the arrow keys.'
          ) : (
            <>Selected hour {pick + 1} of 48 ({int(bins[pick])} buying addresses). Press <strong>Enter</strong> or click <strong>Reveal the activation</strong>.</>
          )}
        </div>

        <div className="actions" style={{ marginBottom: 0 }}>
          {!rev && <button disabled={pick === null} onClick={reveal}>Reveal the activation</button>}
          {rev && <Link className="btn" to={`/study/${id}/event/${rev.event_id}`}>Open this token’s full chart</Link>}
          <button className="ghost" onClick={() => setSkip((s) => s + 1)}>Try another token</button>
          <Link className="btn ghost" to="/">What the whole sample shows</Link>
        </div>
        <Credit env={g.data} />
      </section>

      <p className="small muted">{g.data.total} fully covered token{g.data.total === 1 ? '' : 's'} in this study can appear here. If the spike is hard to find, that is part of the finding.</p>
    </>
  )
}
