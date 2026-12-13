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
  non_solana: 'Not on Solana', unmapped: 'CoinGecko has not linked it to a token address yet', invalid_mint: 'Token address is not valid',
  duplicate_mint: 'Same token listed again later', conflict: 'CoinGecko now points this coin at a different token', multi_chain: 'Also exists on another blockchain',
  outside_dates: 'Outside the dates you picked', pending: 'Listed less than a day ago', no_baseline: 'No trading the day before (it launched as it was listed)',
  empty_review: 'No trades reported the day after; being checked', capped: 'Too many trades to read in full', incomplete: 'Some of its data failed our checks',
  not_collected: 'Not collected yet', expired: 'Data is being refreshed', dust_unavailable: 'A trade has no dollar value, so tiny buys cannot be filtered',
  short_baseline: 'Started trading less than a day before listing',
  below_min_before: 'Too few buying wallets the day before', top5_pre_volume: 'Removed: one of the five most-traded tokens',
  category_stable: 'Stablecoin', category_unknown: 'Type not known', category_wrapped: 'Wrapped asset', category_tokenized_asset: 'Tokenized asset',
  category_lending_receipt: 'Lending or staking receipt', category_community: 'Community token', category_protocol: 'Protocol token',
}
export const reason = (r: string | null | undefined) => (r ? REASONS[r] ?? r.replace(/_/g, ' ') : '')
export const STATES: Record<string, string> = {
  complete: 'complete', capped: 'too many trades to read in full', empty_review: 'no trades reported', error: 'failed our checks', unavailable: 'unavailable',
  not_collected: 'not collected yet', pending: 'not finished yet', expired: 'being refreshed',
}
