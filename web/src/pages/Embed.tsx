import { useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { FILTER_KEYS, qs, type StudyView } from '../api/client'
import { day, int, pct, shortMint, stamp } from '../api/format'
import { EventChart, EventCurveChart } from '../components/Charts'
import { Delta, Loading, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
export function EmbedStudy() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.filter((k) => sp.get(k) !== null).map((k) => [k, sp.get(k)!])), [sp])
  const q = sp.get('week') === '1' ? '?week=1' : qs(filters)
  const study = useApi<StudyView>(`/studies/${id}${q}`)
  if (study.error) return <div className="embed-shell"><Problem error={study.error} retry={study.retry} /></div>
  if (!study.data) return <div className="embed-shell"><Loading /></div>
  const d = study.data
  const s = d.summary
  const totalN = Math.max(1, s.n || 0)

  return (
    <div className="embed-shell">
      <article className="embed-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span className="small muted"><strong>Listed</strong> · Study of {day(d.as_of)}{d.mode === 'fixture' ? ' · TEST DATA' : ''}</span>
          <span className="tag">{int(s.n)} tokens</span>
        </div>
        <h1 style={{ fontSize: 'clamp(19px, 3vw, 24px)', margin: '8px 0 6px' }}>{s.headline}</h1>
        <p className="small muted" style={{ margin: '0 0 10px' }}>{s.subhead}</p>
        {s.n > 0 && (
          <div className="split-bar" role="img" aria-label={`${s.higher} tokens had more buying wallets, ${s.ties} had the same, ${s.lower} had fewer, out of ${s.n}`}>
            {s.higher > 0 && <span className="seg-up" style={{ flex: s.higher / totalN }} />}
            {s.ties > 0 && <span className="seg-tie" style={{ flex: s.ties / totalN }} />}
            {s.lower > 0 && <span className="seg-down" style={{ flex: s.lower / totalN }} />}
          </div>
        )}
        {s.event_curve && s.n > 0 && (
          <div className="chart-well" style={{ marginTop: 12 }}>
            <EventCurveChart curve={s.event_curve} indexed height={210} />
          </div>
        )}
        <div className="embed-foot">
          <span>Data by CoinGecko API · GeckoTerminal · counted by Listed</span>
          <a href={`/study/${id}${q}`} target="_blank" rel="noopener">Open the full study on Listed ↗</a>
        </div>
      </article>
    </div>
  )
}

export function EmbedEvent() {
  const { id, eventId } = useParams()
  const r = useApi<any>(`/studies/${id}/events/${eventId}`)
  if (r.error) return <div className="embed-shell"><Problem error={r.error} retry={r.retry} /></div>
  if (!r.data) return <div className="embed-shell"><Loading what="this token" /></div>
  const e = r.data.event
  const v = e.variants?.['keep|0']

  return (
    <div className="embed-shell">
      <article className="embed-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span className="small muted"><strong>Listed</strong> · One token{r.data.mode === 'fixture' ? ' · TEST DATA' : ''}</span>
          <span className="mono-cell muted">{shortMint(e.mint)}</span>
        </div>
        <h1 style={{ fontSize: 'clamp(19px, 3vw, 24px)', margin: '8px 0 4px' }}>
          {e.name} <span className="ticker-badge">{e.symbol.toUpperCase()}</span>
        </h1>
        <p className="small muted" style={{ margin: '0 0 10px' }}>
          Listed on CoinGecko {stamp(e.t0)} · Buying wallets the day before: <strong>{int(v?.before)}</strong> · the day after: <strong>{int(v?.after)}</strong> · change: <strong>{v ? <Delta v={v.delta} /> : 'n/a'}</strong>
          {v?.repeat_ratio !== null && v?.repeat_ratio !== undefined ? <> · new buyers who came back next day: <strong>{pct(v.repeat_ratio, 1)}</strong></> : null}
          {v?.exit_ratio !== null && v?.exit_ratio !== undefined ? <> · earlier buyers who sold: <strong>{pct(v.exit_ratio, 1)}</strong></> : null}
        </p>
        {e.series && (
          <div className="chart-well">
            <EventChart series={e.series} t0={e.t0} candles={e.candles} height={240} />
          </div>
        )}
        <div className="embed-foot">
          <span>Data by CoinGecko API · spot-checked on Solana</span>
          <a href={`/study/${id}/event/${eventId}`} target="_blank" rel="noopener">See the proof on Listed ↗</a>
        </div>
      </article>
    </div>
  )
}
