import { useEffect, useState } from 'react'

export type ResolvedTheme = 'light' | 'dark'

const KEY = 'color-scheme'
const EVENT = 'listed-theme-change'

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getStoredTheme(): ResolvedTheme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function applyMeta(stored: ResolvedTheme | null) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
  if (meta) meta.content = stored ?? 'light dark'
}

export function getResolvedTheme(): ResolvedTheme {
  return getStoredTheme() ?? getSystemTheme()
}

export function toggleColorScheme(): ResolvedTheme {
  const current = getResolvedTheme()
  const system = getSystemTheme()
  const target: ResolvedTheme = current === 'dark' ? 'light' : 'dark'
  const nextStored: ResolvedTheme | null = target === system ? null : target
  try {
    if (nextStored === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, nextStored)
  } catch {
    /* private mode: still apply to current document */
  }
  applyMeta(nextStored)
  window.dispatchEvent(new Event(EVENT))
  return target
}

export function useResolvedTheme(): ResolvedTheme {
  const [theme, setTheme] = useState<ResolvedTheme>(() => getResolvedTheme())
  useEffect(() => {
    const sync = () => {
      applyMeta(getStoredTheme())
      setTheme(getResolvedTheme())
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', sync)
    window.addEventListener('storage', sync)
    window.addEventListener(EVENT, sync)
    return () => {
      mq.removeEventListener('change', sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener(EVENT, sync)
    }
  }, [])
  return theme
}

export function ThemeToggle() {
  const theme = useResolvedTheme()
  const isDark = theme === 'dark'
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => toggleColorScheme()}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {isDark ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
      <span className="theme-toggle-label">{isDark ? 'Light' : 'Dark'}</span>
    </button>
  )
}
