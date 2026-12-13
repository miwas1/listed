import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { get, type Envelope } from '../api/client'
import { stamp } from '../api/format'
import { Credit, Loading, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Guess() {
  const params = useParams()
  const latest = useApi<Envelope>(params.id ? null : '/studies/latest')
  const id = params.id ?? latest.data?.publication_id
  const [skip, setSkip] = useState(0)
  const g = useApi<any>(id ? `/studies/${id}/guess?skip=${skip}` : null)
  const [pick, setPick] = useState<number | null>(null)
  const [rev, setRev] = useState<any>(null)
  const [err, setErr] = useState<any>(null)
  useEffect(() => { setPick(null); setRev(null) }, [skip, id])
  if (latest.error) return <Problem error={latest.error} retry={latest.retry} />
  if (g.error) return <Problem error={g.error} retry={g.retry} />
  if (err) return <Problem error={err} />
  if (!g.data) return <Loading what="a chart" />
  if (!g.data.available)
    return <div className="notice"><strong>No fully covered token yet.</strong> The guessing chart needs 48 hours on each side of an activation with every window complete. <Link to="/">See the study</Link></div>
  const bins: number[] = g.data.bins
  const max = Math.max(1, ...bins)
  const reveal = () => pick !== null && get(`/studies/${id}/guess/${g.data.challenge_id}/reveal?hour=${pick}`).then(setRev).catch(setErr)
  const key = (e: React.KeyboardEvent) => {
    if (rev) return
    if (e.key === 'ArrowRight') { setPick((p) => Math.min(47, (p ?? 23) + 1)); e.preventDefault() }
    if (e.key === 'ArrowLeft') { setPick((p) => Math.max(0, (p ?? 24) - 1)); e.preventDefault() }
    if (e.key === 'Enter' && pick !== null) { reveal(); e.preventDefault() }
  }
  return (
    <>
      <p className="kicker">Guess the listing</p>
      <h1>Where on this chart did CoinGecko list the token?</h1>
      <p className="dek">Each bar is one hour of distinct buying addresses for a real Solana token, with its name and dates hidden. Pick the hour you think the listing happened, then reveal.</p>
      <div className="guess" role="group" aria-label="48 hourly bars. Use left and right arrow keys to choose an hour, Enter to reveal." tabIndex={0} onKeyDown={key}>
        {bins.map((v, i) => (
          <button key={i} tabIndex={-1} aria-pressed={pick === i} aria-label={`Hour ${i + 1} of 48: ${v} buying addresses${rev && rev.actual_slot === i ? ', actual activation' : ''}`}
            className={rev ? (i === rev.actual_slot ? 'actual' : i < rev.actual_slot ? 'pre' : 'post') : ''}
            style={{ height: `${Math.max(2, (v / max) * 100)}%`, outline: rev && i === rev.actual_slot ? '3px solid var(--ink)' : undefined }}
            onClick={() => !rev && setPick(i)} />
        ))}
      </div>
      <div className="axis"><span>hour 1</span><span>{rev ? `▲ activation at hour ${rev.actual_slot + 1}` : 'time →'}</span><span>hour 48</span></div>
      <p aria-live="polite" className="meta">
        {rev ? <>The activation was at <strong>hour {rev.actual_slot + 1}</strong> ({stamp(rev.t0)}). You picked hour {rev.guess + 1}: <strong>{rev.error_hours === 0 ? 'exactly right' : `${rev.error_hours} hour${rev.error_hours === 1 ? '' : 's'} off`}</strong>.
          {' '}This was <strong>{rev.name}</strong> ({rev.symbol.toUpperCase()}). The marked bar has a dark outline and sits where violet (before) turns green (after).</>
          : pick === null ? 'No hour selected. Click a bar, or focus the chart and use the arrow keys.' : `Selected hour ${pick + 1} of 48 (${bins[pick]} buying addresses).`}
      </p>
      <div className="actions">
        {!rev && <button disabled={pick === null} onClick={reveal}>Reveal the activation</button>}
        {rev && <Link className="btn" to={`/study/${id}/event/${rev.event_id}`}>Open this token’s full chart</Link>}
        <button className="ghost" onClick={() => setSkip((s) => s + 1)}>Try another token</button>
        <Link className="btn ghost" to="/">What the whole sample shows</Link>
      </div>
      <p className="small muted">{g.data.total} fully covered token{g.data.total === 1 ? '' : 's'} in this study can appear here. If the spike is hard to find, that is part of the finding.</p>
      <Credit env={g.data} />
    </>
  )
}
