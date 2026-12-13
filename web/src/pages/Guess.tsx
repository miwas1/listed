import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { get, type Envelope } from '../api/client'
import { int, stamp } from '../api/format'
import { Credit, Loading, Problem, ScrollTable, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Round = {
  challenge_id: string
  symbol: string
  name: string
  event_id: string
  guess: number
  actual_slot: number
  error_hours: number
  peak_slot: number
  peak_error: number
}

const TARGET_ROUNDS = 5

function pipTier(err: number): 'exact' | 'close' | 'far' {
  return err === 0 ? 'exact' : err <= 3 ? 'close' : 'far'
}

function pipEmoji(err: number): string {
  return err === 0 ? '🟩' : err <= 3 ? '🟦' : err <= 8 ? '🟨' : '🟪'
}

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
  const [rounds, setRounds] = useState<Round[]>([])
  const [copiedCard, setCopiedCard] = useState(false)

  useEffect(() => { setPick(null); setHover(null); setRev(null) }, [skip, id])
  useEffect(() => { setRounds([]) }, [id])

  if (latest.error) return <Problem error={latest.error} retry={latest.retry} />
  if (g.error) return <Problem error={g.error} retry={g.retry} />
  if (err) return <Problem error={err} />
  if (!g.data) return <Loading what="a chart" />
  if (!g.data.available)
    return (
      <section className="hero-panel" style={{ textAlign: 'center', paddingBlock: 48 }}>
        <p className="kicker" style={{ justifyContent: 'center' }}><span className="kicker-pill">Guess the listing</span></p>
        <h1 style={{ fontSize: 'clamp(24px, 3vw, 34px)' }}>No token is ready for the game yet.</h1>
        <p className="dek" style={{ marginInline: 'auto' }}>
          The game needs a token with complete data for two days before its listing and two days after. Check back once more data has come in.
        </p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <Link className="btn" to="/">See the study</Link>
        </div>
      </section>
    )

  const bins: number[] = g.data.bins
  const max = Math.max(1, ...bins)
  const peakSlot = bins.indexOf(Math.max(...bins))

  const reveal = () => {
    if (pick === null) return
    get(`/studies/${id}/guess/${g.data.challenge_id}/reveal?hour=${pick}`)
      .then((res) => {
        setRev(res)
        const pk = (res.bins as number[]).indexOf(Math.max(...(res.bins as number[])))
        const rec: Round = {
          challenge_id: res.challenge_id,
          symbol: res.symbol,
          name: res.name,
          event_id: res.event_id,
          guess: res.guess,
          actual_slot: res.actual_slot,
          error_hours: res.error_hours,
          peak_slot: pk,
          peak_error: Math.abs(pk - res.actual_slot),
        }
        setRounds((prev) => (prev.some((x) => x.challenge_id === rec.challenge_id) ? prev : [...prev, rec]))
      })
      .catch(setErr)
  }

  const key = (e: React.KeyboardEvent) => {
    if (rev) return
    if (e.key === 'ArrowRight') { setPick((p) => Math.min(47, (p ?? 23) + 1)); e.preventDefault() }
    if (e.key === 'ArrowLeft') { setPick((p) => Math.max(0, (p ?? 24) - 1)); e.preventDefault() }
    if (e.key === 'Enter' && pick !== null) { reveal(); e.preventDefault() }
  }

  const activeIdx = hover ?? pick
  const goal = Math.min(TARGET_ROUNDS, g.data.total)
  const meanErr = rounds.length ? rounds.reduce((a, r) => a + r.error_hours, 0) / rounds.length : null
  const peakMeanErr = rounds.length ? rounds.reduce((a, r) => a + r.peak_error, 0) / rounds.length : null
  const revPeakErr = rev ? Math.abs(peakSlot - rev.actual_slot) : null

  const shareText = () => {
    const grid = rounds.map((r) => pipEmoji(r.error_hours)).join('')
    const avg = meanErr !== null ? meanErr.toFixed(1) : 'n/a'
    const pkAvg = peakMeanErr !== null ? peakMeanErr.toFixed(1) : 'n/a'
    return [
      `Listed · Guess the CoinGecko listing (${rounds.length} Solana token${rounds.length === 1 ? '' : 's'})`,
      `${grid}  I was ${avg}h off on average`,
      `Always picking the tallest bar: ${pkAvg}h off · Guessing at random: about 12h off`,
      `${location.origin}/guess/${id}`,
    ].join('\n')
  }

  const copyScorecard = () => {
    navigator.clipboard?.writeText(shareText()).then(() => {
      setCopiedCard(true)
      setTimeout(() => setCopiedCard(false), 1800)
    })
  }

  return (
    <>
      <section className="hero-panel guess-intro">
        <p className="kicker">Interactive challenge</p>
        <h1>Guess the listing</h1>
        <p className="dek">Each bar shows how many wallets bought a Solana token in one hour. The token’s name and dates are hidden. Pick the hour you think CoinGecko listed it.</p>
      </section>

      <div className="challenge-bar" aria-label="Challenge progress">
        <div className="challenge-pips">
          <span className="small muted"><strong>{goal} tokens to guess:</strong></span>
          {Array.from({ length: goal }, (_, i) => {
            const r = rounds[i]
            return (
              <span
                key={i}
                className={`pip ${r ? pipTier(r.error_hours) : ''}`}
                title={r ? `${r.symbol.toUpperCase()}: ${r.error_hours}h off` : `Token ${i + 1}`}
              >
                {r ? (r.error_hours === 0 ? '0h' : `±${r.error_hours}h`) : i + 1}
              </span>
            )
          })}
          {rounds.length > goal && <span className="tag info">+{rounds.length - goal} bonus</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {meanErr !== null ? (
            <span className="small muted">
              You: <strong>{meanErr.toFixed(1)}h</strong> off on average · tallest bar: <strong>{peakMeanErr?.toFixed(1)}h</strong> off
            </span>
          ) : (
            <span className="small muted">Can you beat always picking the tallest bar?</span>
          )}
          {rounds.length > 0 && (
            <button type="button" className="ghost small" onClick={copyScorecard}>
              {copiedCard ? 'Score copied' : 'Copy my score'}
            </button>
          )}
        </div>
      </div>

      <section className="guess-stage">
        <div className="guess-hud">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {rev ? (
              <>
                <span className="tag ok">It was {rev.name} ({rev.symbol.toUpperCase()})</span>
                <span className={`tag ${rev.error_hours === 0 ? 'ok' : rev.error_hours <= 3 ? 'info' : 'warn'}`}>
                  {rev.error_hours === 0 ? 'Spot on!' : `${rev.error_hours} hour${rev.error_hours === 1 ? '' : 's'} off`}
                </span>
              </>
            ) : activeIdx !== null ? (
              <span className="tag info">Hour {activeIdx + 1} of 48 · {int(bins[activeIdx])} buying wallets</span>
            ) : (
              <span className="tag">Choose one of the 48 hours</span>
            )}
          </div>
          <span className="small muted">Tallest bar: <strong>{int(max)}</strong> buying wallets · {g.data.total} token{g.data.total === 1 ? '' : 's'} to play</span>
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
                  aria-label={`Hour ${i + 1} of 48: ${v} buying wallets${rev && rev.actual_slot === i ? ', the listing hour' : ''}`}
                  className={cls}
                  onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHover(i) }}
                  onClick={() => !rev && setPick(i)}
                >
                  <span aria-hidden="true" style={{ height: `${Math.max(3, (v / max) * 100)}%` }} />
                </button>
              )
            })}
          </div>
          <div className="axis">
            <span>hour 1</span>
            <span>{rev ? `▲ listed at hour ${rev.actual_slot + 1}` : '48 hours, left to right'}</span>
            <span>hour 48</span>
          </div>
        </div>

        {!rev && (
          <div className="guess-picker">
            <label htmlFor="guess-hour">Your guess</label>
            <select id="guess-hour" value={pick ?? ''} onChange={(event) => setPick(Number(event.target.value))}>
              <option value="" disabled>Select an hour</option>
              {bins.map((v, i) => <option key={i} value={i}>Hour {i + 1} · {int(v)} buying wallets</option>)}
            </select>
          </div>
        )}

        {rev && (
          <div className="legend" style={{ marginTop: 12 }}>
            <span><span className="dot" style={{ background: 'var(--violet)' }} />before the listing</span>
            <span><span className="dot" style={{ background: 'var(--green)' }} />after the listing (outlined bar = the listing hour)</span>
            {rev.guess !== rev.actual_slot && <span><span className="dot" style={{ background: 'var(--amber)' }} />dashed bar = your pick (hour {rev.guess + 1})</span>}
          </div>
        )}

        <div className={`guess-result ${rev ? 'revealed' : ''}`} aria-live="polite">
          {rev ? (
            <>
              CoinGecko listed it at <strong>hour {rev.actual_slot + 1}</strong> ({stamp(rev.t0)}). You picked hour {rev.guess + 1}:{' '}
              <strong>{rev.error_hours === 0 ? 'exactly right' : `${rev.error_hours} hour${rev.error_hours === 1 ? '' : 's'} off`}</strong>.
              {' '}This was <strong>{rev.name}</strong> ({rev.symbol.toUpperCase()}). The outlined bar is where violet (before) turns green (after).
              {revPeakErr !== null && (
                <> Picking the tallest bar (hour {peakSlot + 1}) would have been <strong>{revPeakErr === 0 ? 'spot on' : `${revPeakErr} hour${revPeakErr === 1 ? '' : 's'} off`}</strong>.</>
              )}
            </>
          ) : pick === null ? (
            'Pick a bar or choose an hour from the menu.'
          ) : (
            <>Selected hour {pick + 1} of 48 ({int(bins[pick])} buying wallets). Press <strong>Enter</strong> or click <strong>Reveal the answer</strong>.</>
          )}
        </div>

        <div className="actions" style={{ marginBottom: 0 }}>
          {!rev && <button disabled={pick === null} onClick={reveal}>Reveal the answer</button>}
          {rev && <Link className="btn" to={`/study/${id}/event/${rev.event_id}`}>Open this token’s full chart</Link>}
          <button className="ghost" onClick={() => setSkip((s) => s + 1)}>
            {rev && rounds.length < goal ? `Next token (${rounds.length}/${goal})` : 'Skip to another token'}
          </button>
          <Link className="btn ghost" to="/">See the study’s result</Link>
        </div>
        <Credit env={g.data} />
      </section>

      {rounds.length >= goal && (
        <section className="scorecard" aria-labelledby="scorecard-title">
          <div className="card-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 id="scorecard-title" style={{ margin: 0 }}>Your score ({rounds.length} tokens)</h2>
              <p className="small muted" style={{ margin: '4px 0 0' }}>
                {meanErr! < peakMeanErr!
                  ? 'You beat “always pick the tallest bar”. That is the point: the biggest wave of buying often is not where the listing is.'
                  : 'It is hard to spot a listing on the chart, because the rush of buying often came before it.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={copyScorecard}>{copiedCard ? 'Score copied' : 'Copy my score to post'}</button>
              <button type="button" className="ghost" onClick={() => { setRounds([]); setSkip((s) => s + 1) }}>Play again</button>
            </div>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <div className="stat accent">
              <div className="v">{meanErr?.toFixed(1)}h</div>
              <div className="l">how far off you were on average, over {rounds.length} tokens</div>
            </div>
            <div className="stat before">
              <div className="v">{peakMeanErr?.toFixed(1)}h</div>
              <div className="l">how far off “always pick the tallest bar” was</div>
            </div>
            <div className="stat">
              <div className="v">~12.0h</div>
              <div className="l">how far off a random guess would be</div>
            </div>
          </div>
          <ScrollTable label="Completed guess rounds" compact>
            <table>
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col" className="num">Your pick</th>
                  <th scope="col" className="num">Real listing</th>
                  <th scope="col" className="num">You were off by</th>
                  <th scope="col" className="num">Tallest bar was off by</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r) => (
                  <tr key={r.challenge_id}>
                    <th scope="row">
                      <Link to={`/study/${id}/event/${r.event_id}`}>{r.name}</Link>{' '}
                      <span className="ticker-badge">{r.symbol.toUpperCase()}</span>
                    </th>
                    <td className="num">hr {r.guess + 1}</td>
                    <td className="num">hr {r.actual_slot + 1}</td>
                    <td className="num"><strong>{r.error_hours === 0 ? '0h' : `±${r.error_hours}h`}</strong></td>
                    <td className="num">{r.peak_error === 0 ? '0h' : `±${r.peak_error}h`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </section>
      )}

      <p className="small muted">{g.data.total} token{g.data.total === 1 ? '' : 's'} from this study can appear here. If the listing is hard to spot, that is the point of the study.</p>
    </>
  )
}
