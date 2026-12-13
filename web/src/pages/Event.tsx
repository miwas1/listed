import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { day, hm, int, pct, reason, signed, signedPct, stamp, STATES, usd } from '../api/format'
import { EventChart, HoldersChart } from '../components/Charts'
import { CiteDialog } from '../components/CiteDialog'
import { Credit, Delta, Loading, Mint, Problem, ScrollTable, useApi } from '../components/Shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
const WL: Record<string, string> = { A: 'The day before the listing', B: 'The day after the listing', C: 'The second day after' }

export default function EventPage() {
  const { id, eventId } = useParams()
  const r = useApi<any>(`/studies/${id}/events/${eventId}`)
  const [open, setOpen] = useState<string | null>('delta')
  const [chartMode, setChartMode] = useState<'buyers' | 'usd'>('buyers')
  if (r.error) return <Problem error={r.error} retry={r.retry} />
  if (!r.data) return <Loading what="this token" />
  const e = r.data.event
  const v = e.variants?.['keep|0']
  const drop = e.variants?.['drop|0']
  const sh = e.shifted?.['keep|0']
  const w = e.windows ?? {}
  const range = (l: string) => `${stamp(e.windows_utc[l][0])} to ${stamp(e.windows_utc[l][1])}`
  const synthetic = r.data.mode === 'fixture'
  if (!e.mint)
    return (
      <>
        <p className="kicker"><Link to={`/study/${id}`}>Full report</Link> <span>/</span> <span>Token</span></p>
        <h1>{e.name} <span className="ticker-badge" style={{ fontSize: '0.45em' }}>{e.symbol.toUpperCase()}</span></h1>
        <div className="notice"><strong>Not measured.</strong> {reason(e.status)}. CoinGecko listed this coin on {stamp(e.t0)}, but Listed only measures tokens it can tie to one exact Solana token address. It still appears in the list of tokens we left out.</div>
      </>)
  return (
    <>
      <section className="hero-panel">
        <p className="kicker">
          <Link to="/">Listed</Link> <span>/</span> <Link to={`/study/${id}`}>Full report</Link> <span>/</span> <span>{e.symbol.toUpperCase()}</span>
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ margin: '4px 0 8px' }}>{e.name}</h1>
          <span className="ticker-badge" style={{ fontSize: 14, padding: '4px 10px' }}>{e.symbol.toUpperCase()}</span>
          {r.data.included ? <span className="tag ok">counted in the study</span> : <span className="tag warn">left out of the study: {reason(r.data.reason)}</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
          <span className="small muted">Token address</span>
          <Mint mint={e.mint} />
          <span className="tag">CoinGecko ID <span className="mint">{e.coin_id}</span></span>
          <span className="tag">Type: <strong>{String(e.category).replace(/_/g, ' ')}</strong></span>
          {e.issuer ? <span className="tag">Issuer: {e.issuer}</span> : null}
          {e.platforms?.length ? <span className="tag warn">Also on {e.platforms.join(', ')}</span> : null}
        </div>

        {(e.labels ?? []).length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {(e.labels as string[]).map((lb) => <span key={lb} className="tag">{lb}</span>)}
          </div>
        )}

        <p className="meta" style={{ marginTop: 14, marginBottom: 0 }}>
          {v ? (
            <><strong>{int(v.before)}</strong> wallets bought this token in the day before CoinGecko listed it and <strong>{int(v.after)}</strong> in the day after:{' '}
              <strong>{v.delta === 0 ? 'no change' : `${int(Math.abs(v.delta))} ${v.delta > 0 ? 'more' : 'fewer'}`}</strong>.{' '}</>
          ) : <>The before-and-after comparison is not available for this token yet.{' '}</>}
          CoinGecko listed it on <strong>{stamp(e.t0)}</strong>. That is the moment CoinGecko says it added the coin, not when the token was created or first traded.
          {e.earliest_pool ? <> It had already been trading for about <strong>{e.pool_age_hours >= 48 ? `${int(Math.round(e.pool_age_hours / 24))} days` : `${int(Math.round(e.pool_age_hours))} hours`}</strong>.</> : null}
        </p>

      </section>

      <section className="card">
        <div className="card-header">
          <h2 style={{ marginTop: 0 }}>Buying, hour by hour, around the listing</h2>
          {e.series?.usd?.some((x: any) => x !== null) && (
            <div className="seg" role="group" aria-label="What the bars show">
              <button aria-pressed={chartMode === 'buyers'} onClick={() => setChartMode('buyers')}>Buying wallets per hour</button>
              <button aria-pressed={chartMode === 'usd'} onClick={() => setChartMode('usd')}>Dollars traded per hour</button>
            </div>
          )}
        </div>
        <div className="legend">
          <span><span className="dot" style={{ background: 'var(--violet)' }} />before the listing</span>
          <span><span className="dot" style={{ background: 'var(--green)' }} />after the listing</span>
          <span><span className="dot" style={{ background: 'var(--amber)' }} />price (from one trading pool)</span>
          <span>shaded areas: data missing</span>
        </div>
        <div className="chart-well">
          <EventChart series={e.series} t0={e.t0} candles={e.candles} height={330} mode={chartMode} />
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Each bar is the number of different wallets that bought in that hour. A wallet buying in three different hours appears in three bars, so the bars do not add up to the daily totals below. The price line comes from one trading pool and can differ slightly from the prices used further down.</p>
        <Credit env={r.data} />
      </section>

      <h2>The three days we compare</h2>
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
                  ? <>wallets that bought · {int(x.buys)} buys and {int(x.sells)} sells in total · every trade read</>
                  : <span className="tag warn">{STATES[st] ?? st}{x?.reason ? ` (${String(x.reason).replace(/_/g, ' ')})` : ''}</span>}
              </div>
              <div className="l small">{range(l)}</div>
            </div>
          )
        })}
      </div>

      {v && <p className="meta">Who bought: <strong>{int(v.before - (v.after - v.appeared))}</strong> wallets bought the day before only, <strong>{int(v.after - v.appeared)}</strong> on both days, and <strong>{int(v.appeared)}</strong> the day after only{v.after > 0 ? <> (so {pct(v.appeared / v.after)} of the day-after buyers were new)</> : null}.</p>}

      <h2>What changed for this token</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Click any number to see exactly how it was worked out and where the data came from.</p>
      <div className="row">
        <button className="metricbtn" aria-expanded={open === 'delta'} onClick={() => setOpen(open === 'delta' ? null : 'delta')}>
          <div className="stat">
            <div className="v">{v ? <Delta v={v.delta} /> : 'n/a'}</div>
            <div className="l">change in buying wallets</div>
            <span className="inspect-hint">{open === 'delta' ? 'Hide the working ▴' : 'Show the working ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'repeat'} onClick={() => setOpen(open === 'repeat' ? null : 'repeat')}>
          <div className="stat">
            <div className="v">{v?.repeat_ratio !== null && v?.repeat_ratio !== undefined ? pct(v.repeat_ratio, 1) : 'n/a'}</div>
            <div className="l">new listing-day buyers who bought again on day two</div>
            <span className="inspect-hint">{open === 'repeat' ? 'Hide the working ▴' : 'Show the working ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'volume'} onClick={() => setOpen(open === 'volume' ? null : 'volume')}>
          <div className="stat">
            <div className="v">{e.volume ? usd(e.volume.change) : 'n/a'}</div>
            <div className="l">change in dollars traded</div>
            <span className="inspect-hint">{open === 'volume' ? 'Hide the working ▴' : 'Show the working ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'price'} onClick={() => setOpen(open === 'price' ? null : 'price')}>
          <div className="stat">
            <div className="v">{signedPct(e.price?.change)}</div>
            <div className="l">price change, from the hour before the listing to a day later</div>
            <span className="inspect-hint">{open === 'price' ? 'Hide the working ▴' : 'Show the working ▾'}</span>
          </div>
        </button>
        <button className="metricbtn" aria-expanded={open === 'exits'} onClick={() => setOpen(open === 'exits' ? null : 'exits')}>
          <div className="stat">
            <div className="v">{v?.exit_ratio !== null && v?.exit_ratio !== undefined ? pct(v.exit_ratio, 1) : 'n/a'}</div>
            <div className="l">day-before buyers who sold on listing day (“sell the news”)</div>
            <span className="inspect-hint">{open === 'exits' ? 'Hide the working ▴' : 'Show the working ▾'}</span>
          </div>
        </button>
      </div>

      {open === 'delta' && (
        <div className="drawer" role="region" aria-label="How the change is computed">
          {v ? <>
            <div className="formula">Δ = |B| − |A| = {int(v.after)} − {int(v.before)} = {signed(v.delta)}</div>
            <p>A is the number of different wallets that bought this exact token at least once during {range('A')}. B is the same count over {range('B')}. A wallet that buys many times, or in several pools, is counted once per day.</p>
            {drop && <p>Double-check: ignoring the {int((w.A?.roundtrip_sigs ?? 0) + (w.B?.roundtrip_sigs ?? 0))} trade(s) that buy and sell the token at once gives {int(drop.after)} − {int(drop.before)} = {signed(drop.delta)}.</p>}
            {sh && <p>Ordinary-day check: the same count three days earlier gives {int(sh.after)} − {int(sh.before)} = {signed(sh.delta)}.</p>}
          </> : <p>Not available: {reason(r.data.reason) || 'one of the two days has incomplete data'}. When a day’s data is incomplete we show nothing rather than guess.</p>}
          <p className="small muted">Source: CoinGecko API <span className="mint">{e.endpoints.buyers}</span>, read to the last page. Listing time from <span className="mint">{e.endpoints.activation}</span>; token address from <span className="mint">{e.endpoints.mint}</span>. A wallet is not a person: trading bots, routing services and people with several wallets all distort this count.</p>
        </div>
      )}
      {open === 'repeat' && (
        <div className="drawer" role="region" aria-label="How repeat buying is computed">
          {v && v.returned !== null && v.appeared > 0 ? <>
            <p>Of the <strong>{int(v.after)}</strong> wallets that bought on listing day, <strong>{int(v.appeared)}</strong> had not bought the day before. <strong>{int(v.returned)}</strong> of those bought again the next day.</p>
            <div className="formula">F = B ∖ A = {int(v.appeared)} · R = F ∩ C = {int(v.returned)} · rate = |R| / |F| = {pct(v.repeat_ratio, 1)}</div>
          </> : <p>{v && v.appeared === 0 ? 'No buyer was new on listing day, so there is nothing to measure.' : `Not available: the second day’s data is ${STATES[w.C?.state ?? 'pending'] ?? 'unavailable'}. The main change above does not depend on it.`}</p>}
          {v?.d7_returned !== null && v?.d7_returned !== undefined && (
            <p>A week later (day 7): <strong>{int(v.d7_returned)}</strong> of the same {int(v.appeared)} bought again ({v.appeared > 0 ? pct(v.d7_returned / v.appeared, 1) : 'n/a'}).</p>
          )}
          {v?.d14_returned !== null && v?.d14_returned !== undefined && (
            <p>Two weeks later (day 14): <strong>{int(v.d14_returned)}</strong> of the same {int(v.appeared)} bought again ({v.appeared > 0 ? pct(v.d14_returned / v.appeared, 1) : 'n/a'}).</p>
          )}
          <p className="small muted">Second day: {range('C')}. “New” means the wallet did not buy the day before; it may have bought earlier. Buying again is not the same as still holding.</p>
        </div>
      )}
      {open === 'exits' && (
        <div className="drawer" role="region" aria-label="How pre-buyer exits are computed">
          {v && v.exit_ratio !== null && v.exit_ratio !== undefined ? <>
            <div className="formula">|Buyers_A ∩ Sellers_B| / |Buyers_A| = {int(v.pre_buyers_exited)} / {int(v.before)} = {pct(v.exit_ratio, 1)}</div>
            <p>The number of wallets selling went from <strong>{int(v.sellers_before)}</strong> during {range('A')} to <strong>{int(v.sellers_after)}</strong> during {range('B')} (change {signed(v.sellers_delta)}).</p>
            {drop && drop.exit_ratio !== null && drop.exit_ratio !== undefined && (
              <p>Double-check: ignoring trades that buy and sell at once gives {int(drop.pre_buyers_exited)} / {int(drop.before)} = {pct(drop.exit_ratio, 1)}.</p>
            )}
          </> : <p>Not available: this needs full data for both days and at least one buyer the day before.</p>}
          <p className="small muted">A sell is any trade where the wallet gave up this token. Selling once does not mean the wallet sold everything.</p>
        </div>
      )}
      {open === 'volume' && (
        <div className="drawer" role="region" aria-label="How volume is computed">
          {e.volume ? <div className="formula">{usd(e.volume.after)} − {usd(e.volume.before)} = {usd(e.volume.change)}</div> : <p>Not available: at least one trade has no dollar value, so we do not show a total.</p>}
          <p className="small muted">Dollars traded counts buys and sells together. A trade routed through several pools can be counted more than once. More dollars traded does not mean more buyers.</p>
        </div>
      )}
      {open === 'price' && (
        <div className="drawer" role="region" aria-label="How price is computed">
          {e.price ? <>
            <div className="formula">median {e.price.after ?? 'n/a'} / median {e.price.before ?? 'n/a'} − 1 = {signedPct(e.price.change)}</div>
            <p>{int(e.price.n_before)} usable trade prices in {stamp(e.price.intervals[0][0])} to {stamp(e.price.intervals[0][1])}; {int(e.price.n_after)} in {stamp(e.price.intervals[1][0])} to {stamp(e.price.intervals[1][1])}. {int(e.price.excluded)} trade(s) without a usable price were excluded. {e.price.missing ? 'We need at least three prices in each hour, so no change is shown.' : ''}</p>
          </> : <p>Not available without full data for both days.</p>}
        </div>
      )}

      {(e.concentration || e.dex_breakdown?.length > 0 || e.holders) && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Who did the buying, and where</h2>
          {e.concentration && (
            <div className="row" style={{ marginTop: 8 }}>
              <div className="stat before">
                <div className="v">{pct(e.concentration.before_top5, 1)}</div>
                <div className="l">of buying dollars came from the five biggest buyers, day before (biggest alone: {pct(e.concentration.before_top1, 1)})</div>
              </div>
              <div className="stat after">
                <div className="v">{pct(e.concentration.after_top5, 1)}</div>
                <div className="l">of buying dollars came from the five biggest buyers, day after (biggest alone: {pct(e.concentration.after_top1, 1)})</div>
              </div>
              {e.holders && (
                <div className="stat accent">
                  <div className="v">{e.holders.change !== null && e.holders.change !== undefined ? <Delta v={e.holders.change} /> : 'n/a'}</div>
                  <div className="l">change in number of holders ({int(e.holders.before)} → {int(e.holders.after)}, {signedPct(e.holders.pct_change)})</div>
                </div>
              )}
            </div>
          )}

          {e.dex_breakdown?.length > 0 && (
            <ScrollTable label="Trading by exchange" compact>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Exchange</th>
                    <th scope="col" className="num">Pools</th>
                    <th scope="col" className="num">Buys before</th>
                    <th scope="col" className="num">Buys after</th>
                    <th scope="col" className="num">Dollars traded before</th>
                    <th scope="col" className="num">Dollars traded after</th>
                  </tr>
                </thead>
                <tbody>
                  {e.dex_breakdown.map((drow: any) => (
                    <tr key={drow.dex}>
                      <th scope="row"><span className="ticker-badge">{drow.dex}</span></th>
                      <td className="num">{int(drow.pools)}</td>
                      <td className="num">{int(drow.buys_before)}</td>
                      <td className="num">{int(drow.buys_after)}</td>
                      <td className="num">{usd(drow.usd_before)}</td>
                      <td className="num">{usd(drow.usd_after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollTable>
          )}

          {e.holders?.series?.length > 2 && (
            <div style={{ marginTop: 16 }}>
              <h3>Number of holders, day by day (CoinGecko beta feature)</h3>
              <div className="chart-well">
                <HoldersChart series={e.holders.series} t0={e.t0} height={200} />
              </div>
            </div>
          )}
          <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>
            Exchanges are matched using the trading pools visible today; trades in pools we cannot match appear under “other”. The five-biggest share needs at least five buyers and a dollar value on every buy.
          </p>
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 style={{ marginTop: 0 }}>Proof: trades checked on Solana</h2>
            <p className="small muted" style={{ margin: 0 }}>We take the earliest buy from each day and look it up directly on the Solana blockchain, to confirm the data points at real trades.</p>
          </div>
          <span className="tag ok">Solana Mainnet RPC</span>
        </div>
        {e.evidence?.length ? (
          <ScrollTable label="Sampled transactions checked on Solana" compact>
            <table>
              <thead>
                <tr><th>Day</th><th>Which trade</th><th>Time</th><th>Solana block</th><th>What we confirmed</th><th>See it yourself</th></tr>
              </thead>
              <tbody>
                {e.evidence.map((p: any) => (
                  <tr key={p.signature}>
                    <td><span className="ticker-badge">{p.window}</span></td>
                    <td>{p.role === 'repeat_buy' ? 'a buy by a returning wallet' : 'the earliest buy'}</td>
                    <td className="small">{hm(p.sec)} UTC</td>
                    <td className="mono-cell">{p.slot ?? 'n/a'}</td>
                    <td>
                      {p.status === 'checked' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div><span className="tag ok">✓ confirmed</span></div>
                          <span className="small muted">the trade went through · it is the same trade · it involved this token · {p.checks.attribution === 'owner_and_positive_delta' ? 'the wallet received the token' : 'the wallet paid for the trade but did not receive the token directly'}</span>
                        </div>
                      ) : <span className="tag warn">{p.status === 'failed' ? 'check failed' : 'could not be looked up on Solana'}</span>}
                    </td>
                    <td>
                      {synthetic
                        ? <span className="muted small">test data, no real trade</span>
                        : <a className="btn ghost" style={{ padding: '6px 10px', fontSize: 12.5 }} href={`${e.explorer}${encodeURIComponent(p.signature)}`} target="_blank" rel="noopener">Open in Solana Explorer ↗</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        ) : <p className="muted">No trade has been checked for this token yet.</p>}
        <p className="small muted" style={{ marginBottom: 0, marginTop: 10 }}>A few spot checks show the data points at real trades. They do not prove every single trade.</p>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Similar tokens that were listed later</h2>
        {e.peers?.length ? (
          <ScrollTable label="Later-listed peer tokens" compact>
            <table>
              <thead>
                <tr><th>Similar token</th><th className="num">How close a match (lower is closer)</th><th className="num">Buyers beforehand</th><th className="num">Dollars traded beforehand</th><th className="num">Its change over the same hours</th><th>Listed later, on</th></tr>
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
          </ScrollTable>
        ) : <p className="muted">No similar tokens found for this one ({String(e.peer_reason ?? 'not checked yet').replace(/_/g, ' ')}).</p>}
        {e.adjusted !== null && e.adjusted !== undefined && (
          <p className="meta" style={{ marginBottom: 0 }}>This token’s change minus the typical change of its matches: <strong>{signed(e.adjusted, 1)}</strong>.</p>
        )}
      </section>

      <div className="actions">
        <Link className="btn" to={`/study/${id}`}>← Back to the full report</Link>
        <Link className="btn ghost" to={`/guess/${id}`}>Play the guessing game</Link>
        <a className="btn ghost" href={`/api/v1/studies/${id}/events/${eventId}/card.png`} target="_blank" rel="noopener">Share image (PNG)</a>
        <CiteDialog
          triggerLabel="Quote or embed"
          title={`Quote or embed ${e.name} (${e.symbol.toUpperCase()})`}
          plainCitation={`Listed token audit (${day(r.data.as_of)}): ${e.name} (${e.symbol.toUpperCase()}, mint ${e.mint}), listed on CoinGecko ${stamp(e.t0)}. Buying wallets: ${int(v?.before)} the day before, ${int(v?.after)} the day after (change ${signed(v?.delta)}). Data by CoinGecko API. ${location.origin}/study/${id}/event/${eventId}`}
          markdownCitation={`**${e.name} (${e.symbol.toUpperCase()})** ${int(v?.before)} buying wallets the day before its CoinGecko listing, ${int(v?.after)} the day after (change ${signed(v?.delta)}) ([Listed audit](${location.origin}/study/${id}/event/${eventId}), Data by CoinGecko API)`}
          embedUrl={`${location.origin}/embed/study/${id}/event/${eventId}`}
          embedTitle={`Listed token audit: ${e.name} (${e.symbol.toUpperCase()})`}
          embedHeight={470}
          exports={[
            { label: 'Share image (PNG)', href: `/api/v1/studies/${id}/events/${eventId}/card.png`, external: true },
            { label: 'Share image data (JSON)', href: `/api/v1/studies/${id}/events/${eventId}/card.json`, external: true },
            { label: 'All data for this token (JSON)', href: `/api/v1/studies/${id}/events/${eventId}`, external: true },
          ]}
        />
      </div>
    </>
  )
}
