import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { hm, int, pct, reason, signed, signedPct, stamp, STATES, usd } from '../api/format'
import { EventChart } from '../components/Charts'
import { Credit, Delta, Loading, Mint, Problem, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
const WL: Record<string, string> = { A: 'Day before · [T−24h, T)', B: 'Day after · [T, T+24h)', C: 'Second day · [T+24h, T+48h)' }

export default function EventPage() {
  const { id, eventId } = useParams()
  const r = useApi<any>(`/studies/${id}/events/${eventId}`)
  const [open, setOpen] = useState<string | null>('delta')
  if (r.error) return <Problem error={r.error} retry={r.retry} />
  if (!r.data) return <Loading what="this token" />
  const e = r.data.event
  const v = e.variants?.['keep|0']
  const drop = e.variants?.['drop|0']
  const sh = e.shifted?.['keep|0']
  const w = e.windows ?? {}
  const range = (l: string) => `${stamp(e.windows_utc[l][0])} to ${stamp(e.windows_utc[l][1])} (end exclusive)`
  const synthetic = r.data.mode === 'fixture'
  if (!e.mint)
    return (
      <>
        <p className="kicker"><Link to={`/study/${id}`}>Full report</Link> <span>/</span> <span>Token</span></p>
        <h1>{e.name} <span className="ticker-badge" style={{ fontSize: '0.45em' }}>{e.symbol.toUpperCase()}</span></h1>
        <div className="notice"><strong>No Solana mint.</strong> {reason(e.status)}. CoinGecko activated this coin on {stamp(e.t0)}, but Listed only measures tokens it can tie to one exact Solana mint. It stays in the funnel as an exclusion.</div>
      </>)
  return (
    <>
      <section className="hero-panel">
        <p className="kicker">
          <Link to="/">Listed</Link> <span>/</span> <Link to={`/study/${id}`}>Full report</Link> <span>/</span> <span>One token</span>
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ margin: '4px 0 8px' }}>{e.name}</h1>
          <span className="ticker-badge" style={{ fontSize: 14, padding: '4px 10px' }}>{e.symbol.toUpperCase()}</span>
          {r.data.included ? <span className="tag ok">in the default sample</span> : <span className="tag warn">excluded from the default sample: {reason(r.data.reason)}</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
          <span className="small muted">Mint</span>
          <Mint mint={e.mint} />
          <span className="tag">CoinGecko ID <span className="mint">{e.coin_id}</span></span>
          <span className="tag">Class: <strong>{e.category}</strong></span>
          {e.issuer ? <span className="tag">Issuer: {e.issuer}</span> : null}
          {e.platforms?.length ? <span className="tag warn">Also on {e.platforms.join(', ')}</span> : null}
        </div>

        {(e.labels ?? []).length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {(e.labels as string[]).map((lb) => <span key={lb} className="tag">{lb}</span>)}
          </div>
        )}

        <p className="meta" style={{ marginTop: 14, marginBottom: 0 }}>
          <strong>Activation T = {stamp(e.t0)}</strong> — the second CoinGecko reports in <span className="mint">activated_at</span>. It is not the mint’s creation, a launch or an exchange listing.
          {e.earliest_pool ? <> Oldest pool seen today was created {stamp(e.earliest_pool)} (<strong>{int(Math.round(e.pool_age_hours))} hours</strong> before T).</> : null}
        </p>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Hourly buying addresses around activation</h2>
        <div className="legend">
          <span><span className="dot" style={{ background: 'var(--violet)' }} />before activation</span>
          <span><span className="dot" style={{ background: 'var(--green)' }} />after activation</span>
          <span><span className="dot" style={{ background: 'var(--amber)' }} />hourly close of the provider-selected pool</span>
          <span>shaded bands: no complete data</span>
        </div>
        <div className="chart-well">
          <EventChart series={e.series} t0={e.t0} candles={e.candles} height={330} />
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Each bar counts distinct senders in that hour from scratch; hourly counts are never summed into a day. The price line is one pool chosen by the data provider and can differ from the token-wide trade prices used below.</p>
        <Credit env={r.data} />
      </section>

      <h2>The three windows</h2>
      <div className="row">
        {(['A', 'B', 'C'] as const).map((l) => {
          const x = w[l]
          const st = x?.state ?? (e.pending?.includes(l) ? 'pending' : 'not_collected')
          return (
            <div key={l} className={`stat ${l === 'A' ? 'before' : 'after'}`}>
              <div className="l"><strong>{WL[l]}</strong></div>
              <div className="v">{st === 'complete' ? int(x.buyers) : '—'}</div>
              <div className="l">
                {st === 'complete'
                  ? <>distinct buying addresses · {int(x.buys)} buys, {int(x.sells)} sells · {int(x.pages)} page{x.pages === 1 ? '' : 's'} read to the end</>
                  : <span className="tag warn">{STATES[st] ?? st}{x?.reason ? ` (${String(x.reason).replace(/_/g, ' ')})` : ''}</span>}
              </div>
              <div className="l small">{range(l)}</div>
            </div>
          )
        })}
      </div>

      {v && <p className="meta">Who bought: <strong>{int(v.before - (v.after - v.appeared))}</strong> addresses bought the day before only, <strong>{int(v.after - v.appeared)}</strong> on both days, and <strong>{int(v.appeared)}</strong> the day after only{v.after > 0 ? <> ({pct(v.appeared / v.after)} of day-after buying addresses were new)</> : null}.</p>}

      <h2>Results for this token</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Select any card below to inspect its exact formula, operands, source endpoint, and UTC range.</p>
      <div className="row">
        <button className="metricbtn" aria-expanded={open === 'delta'} onClick={() => setOpen(open === 'delta' ? null : 'delta')}>
          <div className="stat">
            <div className="v">{v ? <Delta v={v.delta} /> : 'n/a'}</div>
            <div className="l">change in distinct buying addresses</div>
            <span className="inspect-hint">{open === 'delta' ? 'Hide formula ▴' : 'Inspect formula ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'repeat'} onClick={() => setOpen(open === 'repeat' ? null : 'repeat')}>
          <div className="stat">
            <div className="v">{v?.repeat_ratio !== null && v?.repeat_ratio !== undefined ? pct(v.repeat_ratio, 1) : 'n/a'}</div>
            <div className="l">new day-one addresses that bought again on day two</div>
            <span className="inspect-hint">{open === 'repeat' ? 'Hide formula ▴' : 'Inspect formula ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'volume'} onClick={() => setOpen(open === 'volume' ? null : 'volume')}>
          <div className="stat">
            <div className="v">{e.volume ? usd(e.volume.change) : 'n/a'}</div>
            <div className="l">change in gross observed swap volume</div>
            <span className="inspect-hint">{open === 'volume' ? 'Hide formula ▴' : 'Inspect formula ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'price'} onClick={() => setOpen(open === 'price' ? null : 'price')}>
          <div className="stat">
            <div className="v">{signedPct(e.price?.change)}</div>
            <div className="l">median trade price, hour before vs hour 23–24 after</div>
            <span className="inspect-hint">{open === 'price' ? 'Hide formula ▴' : 'Inspect formula ▾'}</span>
          </div>
        </button>
      </div>

      {open === 'delta' && (
        <div className="drawer" role="region" aria-label="How the change is computed">
          {v ? <>
            <div className="formula">Δ = |B| − |A| = {int(v.after)} − {int(v.before)} = {signed(v.delta)}</div>
            <p>|A| is the number of distinct transaction senders with at least one swap leg whose received token is exactly this mint during {range('A')}. |B| is the same over {range('B')}. A sender buying many times, or in several pools, counts once per window.</p>
            {drop && <p>Robustness: ignoring the {int((w.A?.roundtrip_sigs ?? 0) + (w.B?.roundtrip_sigs ?? 0))} transaction(s) that both buy and sell the token gives {int(drop.after)} − {int(drop.before)} = {signed(drop.delta)}.</p>}
            {sh && <p>Timing check: the same calculation 72 hours earlier gives {int(sh.after)} − {int(sh.before)} = {signed(sh.delta)}.</p>}
          </> : <p>Not available: {reason(r.data.reason) || 'a window is incomplete'}. A failed or capped window withholds the change rather than guessing.</p>}
          <p className="small muted">Source: CoinGecko API <span className="mint">{e.endpoints.buyers}</span>, paged to the final cursor. Activation from <span className="mint">{e.endpoints.activation}</span>; mint from <span className="mint">{e.endpoints.mint}</span>. Senders are addresses: routers, bots and multi-wallet users distort this proxy.</p>
        </div>
      )}
      {open === 'repeat' && (
        <div className="drawer" role="region" aria-label="How repeat buying is computed">
          {v && v.returned !== null && v.appeared > 0 ? <>
            <p>Of <strong>{int(v.after)}</strong> buying addresses on day one, <strong>{int(v.appeared)}</strong> were absent during the prior day. <strong>{int(v.returned)}</strong> of those bought again the following day.</p>
            <div className="formula">F = B ∖ A = {int(v.appeared)} · R = F ∩ C = {int(v.returned)} · rate = |R| / |F| = {pct(v.repeat_ratio, 1)}</div>
          </> : <p>{v && v.appeared === 0 ? 'No address was new on day one, so there is no denominator.' : `Not available: the second-day window is ${STATES[w.C?.state ?? 'pending'] ?? 'unavailable'}. The change above does not depend on it.`}</p>}
          {v?.d7_returned !== null && v?.d7_returned !== undefined && <p>On day 7: {int(v.d7_returned)} of the same {int(v.appeared)} bought again.</p>}
          <p className="small muted">Second day: {range('C')}. “New” means absent in the prior 24 hours, not first-ever. This is repeat buying, not continued holding.</p>
        </div>
      )}
      {open === 'volume' && (
        <div className="drawer" role="region" aria-label="How volume is computed">
          {e.volume ? <div className="formula">{usd(e.volume.after)} − {usd(e.volume.before)} = {usd(e.volume.change)}</div> : <p>Not available: at least one trade in a window has no USD amount, which suppresses the total.</p>}
          <p className="small muted">Gross observed swap volume: buys and sells, once per provider leg. Multi-hop trades may contribute more than one leg. A volume change is not a change in people.</p>
        </div>
      )}
      {open === 'price' && (
        <div className="drawer" role="region" aria-label="How price is computed">
          {e.price ? <>
            <div className="formula">median {e.price.after ?? 'n/a'} / median {e.price.before ?? 'n/a'} − 1 = {signedPct(e.price.change)}</div>
            <p>{int(e.price.n_before)} valid trade prices in {stamp(e.price.intervals[0][0])} to {stamp(e.price.intervals[0][1])}; {int(e.price.n_after)} in {stamp(e.price.intervals[1][0])} to {stamp(e.price.intervals[1][1])}. {int(e.price.excluded)} trade(s) without a usable price were excluded. {e.price.missing ? 'At least three prices per hour are required, so no change is shown.' : ''}</p>
          </> : <p>Not available without complete day-before and day-after windows.</p>}
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 style={{ marginTop: 0 }}>Checked on Solana</h2>
            <p className="small muted" style={{ margin: 0 }}>One deterministic sample per window (earliest buy, then lowest ID), fetched at finalized commitment from Solana mainnet.</p>
          </div>
          <span className="tag ok">Solana Mainnet RPC</span>
        </div>
        {e.evidence?.length ? (
          <div className="tablewrap compact" tabIndex={0} role="region" aria-label="Sampled transactions checked on Solana">
            <table>
              <thead>
                <tr><th>Window</th><th>Sampled trade</th><th>Time (feed)</th><th>Slot</th><th>Checked facts</th><th>Transaction</th></tr>
              </thead>
              <tbody>
                {e.evidence.map((p: any) => (
                  <tr key={p.signature}>
                    <td><span className="ticker-badge">{p.window}</span></td>
                    <td>{p.role === 'repeat_buy' ? 'buy by a repeat sender' : 'earliest buy'}</td>
                    <td className="small">{hm(p.sec)} UTC</td>
                    <td className="mono-cell">{p.slot ?? 'n/a'}</td>
                    <td>
                      {p.status === 'checked' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div><span className="tag ok">✓ transaction checked</span></div>
                          <span className="small muted">succeeded · signature matches · mint in token balances · {p.checks.attribution === 'owner_and_positive_delta' ? 'sender owns an account that received the token' : 'sender proxy only (the fee payer did not directly receive the token)'}</span>
                        </div>
                      ) : <span className="tag warn">{p.status === 'failed' ? 'check failed' : 'unavailable: RPC returned no transaction'}</span>}
                    </td>
                    <td>
                      {synthetic
                        ? <span className="muted small">synthetic signature</span>
                        : <a className="btn ghost" style={{ padding: '6px 10px', fontSize: 12.5 }} href={`${e.explorer}${encodeURIComponent(p.signature)}`} target="_blank" rel="noopener">Open in Solana Explorer ↗</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No sampled transaction has been verified for this token yet.</p>}
        <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>A handful of checks shows the feed points at real transactions; it does not certify every row.</p>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Later-listed peers</h2>
        {e.peers?.length ? (
          <div className="tablewrap compact" tabIndex={0} role="region" aria-label="Later-listed peer tokens">
            <table>
              <thead>
                <tr><th>Peer</th><th className="num">Match distance</th><th className="num">Pre-event buyers</th><th className="num">Pre-event volume</th><th className="num">Its change over the same hours</th><th>Activated later on</th></tr>
              </thead>
              <tbody>
                {e.peers.map((p: any) => (
                  <tr key={p.mint}>
                    <td><span className="ticker-badge">{(p.symbol ?? '').toUpperCase()}</span> <span className="mint">{p.mint.slice(0, 4)}…{p.mint.slice(-4)}</span></td>
                    <td className="num">{p.distance?.toFixed(2)}</td>
                    <td className="num">{int(p.pre.buyers)}</td>
                    <td className="num">{usd(p.pre.gross_usd)}</td>
                    <td className="num"><Delta v={p.delta} /></td>
                    <td className="small">{stamp(p.listed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No matched peers: {String(e.peer_reason ?? 'not evaluated yet').replace(/_/g, ' ')}.</p>}
        {e.adjusted !== null && e.adjusted !== undefined && (
          <p className="meta" style={{ marginBottom: 0 }}>This token’s change minus its peers’ median: <strong>{signed(e.adjusted, 1)}</strong>.</p>
        )}
      </section>

      <div className="actions">
        <Link className="btn ghost" to={`/study/${id}`}>← Back to the full report</Link>
        <Link className="btn ghost" to={`/guess/${id}`}>Guess another listing</Link>
      </div>
    </>
  )
}
