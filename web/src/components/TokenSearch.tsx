import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, type Envelope } from '../api/client'
import { shortMint } from '../api/format'
import { verdict, type SearchView } from '../api/verdict'
import { useApi } from './Shared'

type Props = { studyId?: string; variant?: 'header' | 'page'; initial?: string; autoFocus?: boolean }

/** Look up any token by name, ticker or address. Each suggestion already says whether its rush came before the listing. */
export function TokenSearch({ studyId, variant = 'header', initial = '', autoFocus = false }: Props) {
  const latest = useApi<Envelope>(studyId ? null : '/studies/latest')
  const id = studyId ?? latest.data?.publication_id
  const nav = useNavigate()
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState(initial)
  const [res, setRes] = useState<SearchView | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)

  useEffect(() => { setQ(initial) }, [initial])
  useEffect(() => {
    const term = q.trim()
    if (!id || term.length < 2) { setRes(null); return }
    const ac = new AbortController()
    const timer = setTimeout(() => {
      get<SearchView>(`/studies/${id}/search?q=${encodeURIComponent(term)}&limit=6`, ac.signal)
        .then((r) => { setRes(r); setActive(-1) })
        .catch(() => {})
    }, 180)
    return () => { clearTimeout(timer); ac.abort() }
  }, [q, id])
  useEffect(() => {
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [])

  const rows = res?.results ?? []
  const showList = open && q.trim().length >= 2 && res !== null
  const all = () => { setOpen(false); nav(`/search?q=${encodeURIComponent(q.trim())}`) }
  const pick = (i: number) => {
    const r = rows[i]
    setOpen(false)
    setActive(-1)
    nav(r.mint ? `/study/${id}/event/${r.event_id}` : `/search?q=${encodeURIComponent(r.coin_id)}`)
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { setOpen(true); setActive((a) => Math.min(rows.length - 1, a + 1)); e.preventDefault() }
    else if (e.key === 'ArrowUp') { setActive((a) => Math.max(-1, a - 1)); e.preventDefault() }
    else if (e.key === 'Escape') setOpen(false)
    else if (e.key === 'Enter') { if (active >= 0 && rows[active]) pick(active); else if (q.trim().length >= 2) all(); e.preventDefault() }
  }

  return (
    <div className={`token-search ${variant}`} ref={box} role="search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        type="search"
        role="combobox"
        aria-label="Look up a token by name, ticker or address"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        placeholder={variant === 'page' ? 'Type a token name, ticker or address' : 'Look up a token'}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); setRes(null) }}
        onFocus={() => setOpen(true)}
        onKeyDown={key}
      />
      {showList && (
        <div className="token-search-pop">
          <ul id={listId} role="listbox" aria-label="Matching tokens">
            {rows.map((r, i) => {
              const v = verdict(r)
              return (
                <li key={r.event_id} id={`${listId}-${i}`} role="option" aria-selected={i === active} onPointerEnter={() => setActive(i)} onClick={() => pick(i)}>
                  <span className="ts-name"><strong>{r.name}</strong> <span className="ticker-badge">{r.symbol.toUpperCase()}</span> <span className="mint">{shortMint(r.mint)}</span></span>
                  <span className={`ts-verdict ${v.tone}`}>{v.title}</span>
                </li>
              )
            })}
          </ul>
          {rows.length === 0 && <p className="ts-empty">No token matches “{q.trim()}” among the {res!.searched} most recent CoinGecko listings.</p>}
          {res!.total > 0 && (
            <button type="button" className="link ts-all" onClick={all}>
              See {res!.total === 1 ? 'the full answer' : `all ${res!.total} matches`} →
            </button>
          )}
        </div>
      )}
    </div>
  )
}
