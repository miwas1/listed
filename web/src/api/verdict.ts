import { int, reason } from './format'

export type SearchRow = {
  event_id: string; coin_id: string; symbol: string; name: string; mint: string | null; t0: number; category: string
  included: boolean; reason: string | null; before: number | null; after: number | null; delta: number | null
  new_share: number | null; peak_hour: number | null; timing: 'before' | 'after' | null; match: string
}
export type SearchView = {
  publication_id: string; query: string; searched: number; total: number; measured: number; rush_before: number
  hint: 'type_more' | 'no_match' | null; results: SearchRow[]
}

const hrs = (n: number) => `${n} hour${n === 1 ? '' : 's'}`

/** The study's answer for one token, in one short line and one longer one. Describes timing only, never cause. */
export function verdict(r: SearchRow): { tone: 'before' | 'after' | 'none'; title: string; detail: string } {
  const counts = r.before !== null && r.after !== null && r.delta !== null
    ? `${int(r.before)} buying wallets the day before, ${int(r.after)} the day after (${r.delta === 0 ? 'no change' : `${int(Math.abs(r.delta))} ${r.delta > 0 ? 'more' : 'fewer'}`}).`
    : ''
  const left = !r.included && r.reason ? ` Left out of the study: ${reason(r.reason).toLowerCase()}.` : ''
  if (r.timing === 'before')
    return { tone: 'before', title: 'The rush came before the listing', detail: `Busiest buying hour was ${hrs(-r.peak_hour!)} before CoinGecko listed it. ${counts}${left}` }
  if (r.timing === 'after')
    return {
      tone: 'after', title: 'The rush came after the listing',
      detail: `Busiest buying hour was ${r.peak_hour === 0 ? 'the first hour after' : `${hrs(r.peak_hour!)} after`} CoinGecko listed it. ${counts}${left}`,
    }
  if (counts) return { tone: 'none', title: r.delta! < 0 ? 'Fewer buyers after the listing' : r.delta! > 0 ? 'More buyers after the listing' : 'Same number of buyers', detail: `${counts} The hour-by-hour data is incomplete, so we cannot say when the rush came.${left}` }
  return { tone: 'none', title: 'Not measured', detail: r.reason ? `${reason(r.reason)}.` : 'There is not enough data for this token yet.' }
}
