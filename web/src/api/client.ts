// Typed-enough API client. The browser only ever talks to this origin's /api.
export type Source = { text: string; url: string; onchain: string; onchain_url: string; note: string }
export type Envelope = { mode: 'fixture' | 'live'; publication_id: string; as_of: number; expires: number; version: string; source: Source }
export type Point = {
  event_id: string; symbol: string; name: string; mint: string; t0: number; category: string
  pool_age_hours?: number | null
  before: number; after: number; delta: number; appeared: number; returned: number | null; repeat_ratio: number | null
  d7_returned?: number | null; d14_returned?: number | null
  sellers_before?: number | null; sellers_after?: number | null; sellers_delta?: number | null
  pre_buyers_exited?: number | null; exit_ratio?: number | null
  volume_before: string | null; volume_after: string | null; price_change: number | null
  shifted_delta: number | null; adjusted: number | null
  top5_buyer_share_after?: number | null; holders_change?: number | null; holders_pct?: number | null
  evidence_checked: number
}
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Summary = any
export type StudyView = Envelope & { digest?: string; summary: Summary; baseline: any; filter_options: any; weekly: any }
export type ArchiveItem = {
  publication_id: string; as_of: number; expires: number; created: number; version: string; digest: string
  headline: string; subhead: string; tier: string
  n: number; higher: number; lower: number; ties: number; median: number | null
  repeat_pooled_rate: number | null; repeat_median_rate: number | null
  turnover_median_new_share: number | null; exit_median_rate: number | null
  sample_earliest: number | null; sample_latest: number | null
}
export type ArchiveView = { mode: 'fixture' | 'live'; version: string; source: Source; count: number; studies: ArchiveItem[] }
export type ApiError = { status: number; code: string; message: string; alternative?: string | null }

export const FILTER_KEYS = ['from_day', 'until_day', 'class', 'multi', 'min_before', 'drop5', 'roundtrips', 'dust', 'short'] as const
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>

export function qs(f: Record<string, string | number | undefined | null>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? '?' + s : ''
}

export async function get<T = any>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch('/api/v1' + path, { signal, headers: { accept: 'application/json' } })
  if (!r.ok) {
    let body: any = {}
    try { body = await r.json() } catch { /* not json */ }
    const e: ApiError = { status: r.status, code: body?.error?.code ?? 'error', message: body?.error?.message ?? 'The request failed.', alternative: body?.error?.alternative }
    throw e
  }
  return r.json()
}
