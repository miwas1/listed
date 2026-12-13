import { useEffect, useState, type ReactNode } from 'react'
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
        <strong>This study has expired.</strong> Its inputs are no longer served, and newer data is never relabelled as the old result.{' '}
        {error.alternative ? <Link to={`/study/${error.alternative}`}>Open the current study</Link> : <Link to="/">Go to the current study</Link>}
      </div>
    )
  if (error.status === 503)
    return (
      <div className="notice" role="status">
        <strong>No study is published yet.</strong> The collector is still gathering and validating complete windows. Nothing is shown until a real, validated result exists.
        {retry && <div className="actions"><button onClick={retry}>Retry</button></div>}
      </div>
    )
  return (
    <div className="notice err" role="alert">
      <strong>{error.status === 404 ? 'Not found.' : 'Something went wrong.'}</strong> {error.message}
      {retry && error.status !== 404 && <div className="actions"><button onClick={retry}>Retry</button></div>}
    </div>
  )
}

export const Loading = ({ what = 'the study' }: { what?: string }) => (
  <div className="loading-box" role="status">
    <span className="spinner" aria-hidden="true" />
    <span>Loading {what}…</span>
  </div>
)

export function Credit({ env, extra }: { env?: Envelope | null; extra?: ReactNode }) {
  return (
    <p className="credit">
      <a href="https://www.coingecko.com/en/api?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">Data by CoinGecko API</a>
      {' · '}
      <a href="https://www.geckoterminal.com/?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">on-chain data powered by GeckoTerminal</a>
      {env ? <> · as of {stamp(env.as_of)}</> : null}
      {extra ? <> · {extra}</> : null}
      . Counts and comparisons are computed by Listed, not CoinGecko fields.
    </p>
  )
}

export function Mint({ mint }: { mint: string }) {
  const [done, setDone] = useState(false)
  return (
    <span className="mint-chip">
      <span className="mint">{mint}</span>
      <button type="button" className="link small" onClick={() => navigator.clipboard?.writeText(mint).then(() => { setDone(true); setTimeout(() => setDone(false), 1400) })}>
        {done ? 'Copied' : 'Copy mint'}
      </button>
    </span>
  )
}

export const Delta = ({ v }: { v: number | null | undefined }) =>
  v === null || v === undefined ? <span className="muted">n/a</span> : <span className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>{v > 0 ? '+' : v < 0 ? '−' : ''}{Math.abs(v).toLocaleString('en-US')}</span>
