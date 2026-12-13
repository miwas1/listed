import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { get, type ApiError, type Envelope } from '../api/client'
import { stamp } from '../api/format'

export function useApi<T>(path: string | null): { data: T | null; error: ApiError | null; loading: boolean; retry: () => void } {
  const [state, set] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: !!path })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    const ac = new AbortController() // stale requests are cancelled when inputs change
    set((s) => ({ ...s, loading: true, error: null }))
    get<T>(path, ac.signal)
      .then((data) => set({ data, error: null, loading: false }))
      .catch((e) => { if (e?.name !== 'AbortError') set({ data: null, error: e as ApiError, loading: false }) })
    return () => ac.abort()
  }, [path, n])
  return { ...state, retry: () => setN((x) => x + 1) }
}

export function Problem({ error, retry }: { error: ApiError; retry?: () => void }) {
  if (error.status === 410)
    return (
      <div className="notice" role="alert">
        <strong>This study is no longer available.</strong> Studies are kept for seven days, and we never pass off newer data as an old result.{' '}
        {error.alternative ? <Link to={`/study/${error.alternative}`}>Open the current study</Link> : <Link to="/">Go to the current study</Link>}
      </div>
    )
  if (error.status === 503)
    return (
      <div className="notice" role="status">
        <strong>No study is published yet.</strong> We are still collecting and checking the data. Nothing is shown until there is a real, checked result.
        {retry && <div className="actions"><button onClick={retry}>Try again</button></div>}
      </div>
    )
  return (
    <div className="notice err" role="alert">
      <strong>{error.status === 404 ? 'Not found.' : 'Something went wrong.'}</strong> {error.message}
      {retry && error.status !== 404 && <div className="actions"><button onClick={retry}>Try again</button></div>}
    </div>
  )
}

export const Loading = ({ what = 'the study' }: { what?: string }) => (
  <div className="loading-box" role="status">
    <span className="spinner" aria-hidden="true" />
    <span>Loading {what}…</span>
  </div>
)

export function ScrollTable({ label, compact, children }: { label: string; compact?: boolean; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  const hintId = useId()
  const [canScroll, setCanScroll] = useState(false)
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const measure = () => setCanScroll(el.scrollWidth > el.clientWidth + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    const table = el.firstElementChild
    if (table) observer.observe(table)
    measure()
    return () => observer.disconnect()
  }, [])

  return (
    <div className="table-section">
      {canScroll && <p className="table-hint" id={hintId}><span aria-hidden="true">↔</span> Scroll sideways to see all columns</p>}
      <div ref={viewport} className={compact ? 'tablewrap compact' : 'tablewrap'} tabIndex={0} role="region" aria-label={label} aria-describedby={canScroll ? hintId : undefined}>
        {children}
      </div>
    </div>
  )
}

export function Credit({ env, extra }: { env?: Envelope | null; extra?: ReactNode }) {
  return (
    <p className="credit">
      <a href="https://www.coingecko.com/en/api?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">Data by CoinGecko API</a>
      {' · '}
      <a href="https://www.geckoterminal.com/?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">on-chain data powered by GeckoTerminal</a>
      {env ? <> · as of {stamp(env.as_of)}</> : null}
      {extra ? <> · {extra}</> : null}
      . The counts and comparisons are worked out by Listed; they are not CoinGecko’s own figures.
    </p>
  )
}

export function Mint({ mint }: { mint: string }) {
  const [done, setDone] = useState(false)
  return (
    <span className="mint-chip">
      <span className="mint">{mint}</span>
      <button type="button" className="link small" onClick={() => navigator.clipboard?.writeText(mint).then(() => { setDone(true); setTimeout(() => setDone(false), 1400) })}>
        {done ? 'Copied' : 'Copy address'}
      </button>
    </span>
  )
}

export const Delta = ({ v }: { v: number | null | undefined }) =>
  v === null || v === undefined ? <span className="muted">n/a</span> : <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>{v > 0 ? '+' : v < 0 ? '−' : ''}{Math.abs(v).toLocaleString('en-US')}</span>
