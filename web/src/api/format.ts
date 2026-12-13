const nf = new Intl.NumberFormat('en-US')
export const int = (n: number | null | undefined) => (n === null || n === undefined ? 'n/a' : nf.format(n))
export const signed = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : n < 0 ? '−' : '') + new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(Math.abs(n))
export const pct = (r: number | null | undefined, digits = 0) =>
  r === null || r === undefined ? 'n/a' : new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: digits }).format(r)
export const signedPct = (r: number | null | undefined) => (r === null || r === undefined ? 'n/a' : (r > 0 ? '+' : r < 0 ? '−' : '') + pct(Math.abs(r), 1))
export const usd = (v: string | number | null | undefined) => {
  if (v === null || v === undefined) return 'n/a'
  const n = Number(v)
  if (!Number.isFinite(n)) return 'n/a'
  return (n < 0 ? '−' : '') + '$' + new Intl.NumberFormat('en-US', { notation: Math.abs(n) >= 100000 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }).format(Math.abs(n))
}
const dOpt: Intl.DateTimeFormatOptions = { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }
export const day = (t: number | null | undefined) => (t ? new Date(t * 1000).toLocaleDateString('en-GB', dOpt) : 'n/a')
export const stamp = (t: number | null | undefined) =>
  t ? new Date(t * 1000).toLocaleString('en-GB', { ...dOpt, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) + ' UTC' : 'n/a'
export const hm = (t: number) => new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
export const shortMint = (m: string | null | undefined) => (m ? m.slice(0, 4) + '…' + m.slice(-4) : 'n/a')

export const REASONS: Record<string, string> = {
  non_solana: 'Not on Solana', unmapped: 'No platform mapping from CoinGecko yet', invalid_mint: 'Mint failed validation',
  duplicate_mint: 'Later duplicate of the same mint', conflict: 'Coin ID now maps to a different mint', multi_chain: 'Also listed on another chain',
  outside_dates: 'Outside the selected dates', pending: 'Day-after window has not closed yet', no_baseline: 'No trading in the day before (launch coincides with activation)',
  empty_review: 'No trades reported in the day after; under review', capped: 'Too many trades to page fully within budget', incomplete: 'A window failed validation or could not be fetched',
  not_collected: 'Not collected yet', expired: 'Cached input expired; awaiting refresh', dust_unavailable: 'Dust filter unavailable (a trade has no USD amount)',
  short_baseline: 'Oldest pool is under 24 hours old at listing (no full day before)',
  below_min_before: 'Fewer prior buying addresses than the minimum', top5_pre_volume: 'Removed: top five by pre-event volume',
  category_stable: 'Stablecoin', category_unknown: 'Unclassified', category_wrapped: 'Wrapped asset', category_tokenized_asset: 'Tokenized asset',
  category_lending_receipt: 'Lending or staking receipt', category_community: 'Community token', category_protocol: 'Protocol token',
}
export const reason = (r: string | null | undefined) => (r ? REASONS[r] ?? r.replace(/_/g, ' ') : '')
export const STATES: Record<string, string> = {
  complete: 'complete', capped: 'page cap reached', empty_review: 'no trades reported', error: 'failed validation', unavailable: 'unavailable',
  not_collected: 'not collected yet', pending: 'pending', expired: 'expired',
}
