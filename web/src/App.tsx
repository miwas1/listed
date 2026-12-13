import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import Home from './pages/Home'
import Study from './pages/Study'
import EventPage from './pages/Event'
import Guess from './pages/Guess'
import Method from './pages/Method'
import { useApi } from './components/Shared'
import { ThemeToggle } from './components/Theme'

export default function App() {
  const health = useApi<{ mode: string; version: string }>('/health')
  const loc = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  const isFixture = health.data?.mode === 'fixture'
  return (
    <>
      <a className="sr" href="#main">Skip to content</a>
      {isFixture && (
        <div className="banner" role="note">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <span>SYNTHETIC TEST DATA · every token, address and number on this page is invented</span>
        </div>
      )}
      <header className="site">
        <div className="wrap">
          <div className="header-left">
            <NavLink to="/" className="brand">
              <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
                <defs>
                  <linearGradient id="lm-bg" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#0f172a" />
                    <stop offset="100%" stopColor="#1e1b4b" />
                  </linearGradient>
                  <linearGradient id="lm-em" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#34d399" />
                    <stop offset="100%" stopColor="#059669" />
                  </linearGradient>
                  <linearGradient id="lm-vi" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#a78bfa" />
                    <stop offset="100%" stopColor="#7c3aed" />
                  </linearGradient>
                </defs>
                <rect width="32" height="32" rx="8" fill="url(#lm-bg)" />
                <rect x="6" y="12" width="4" height="13" rx="1.5" fill="url(#lm-vi)" />
                <rect x="11.5" y="16" width="3.5" height="9" rx="1.5" fill="url(#lm-vi)" opacity="0.75" />
                <rect x="16.5" y="6" width="1.5" height="20" rx="0.75" fill="#f8fafc" opacity="0.9" />
                <rect x="19.5" y="13" width="3.5" height="12" rx="1.5" fill="url(#lm-em)" />
                <rect x="24.5" y="9" width="3.5" height="16" rx="1.5" fill="url(#lm-em)" />
              </svg>
              <span>Listed</span>
              {health.data && (
                <span className={`mode-pill ${isFixture ? 'fixture' : ''}`}>
                  <span className="mode-dot" aria-hidden="true" />
                  {isFixture ? 'Fixture' : 'Live'}
                </span>
              )}
            </NavLink>
            <nav className="primary-nav" aria-label="Main">
              <NavLink to="/" end>The study</NavLink>
              <NavLink to="/guess">Guess the listing</NavLink>
              <NavLink to="/method">Method</NavLink>
            </nav>
          </div>
          <ThemeToggle />
        </div>
      </header>
      <main id="main">
        <div className="wrap">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/study/:id" element={<Study />} />
            <Route path="/study/:id/event/:eventId" element={<EventPage />} />
            <Route path="/guess" element={<Guess />} />
            <Route path="/guess/:id" element={<Guess />} />
            <Route path="/method" element={<Method />} />
            <Route path="*" element={<div className="notice"><strong>Page not found.</strong> <NavLink to="/">Back to the study</NavLink></div>} />
          </Routes>
        </div>
      </main>
      <footer className="site">
        <div className="wrap footer-grid">
          <div>
            <p>
              <a href="https://www.coingecko.com/en/api?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">Powered by CoinGecko API</a>
              {' · '}on-chain data powered by <a href="https://www.geckoterminal.com/?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">GeckoTerminal</a>
              {' · '}transactions checked against Solana mainnet.
            </p>
            <p>
              Listed is an independent research tool built for the Long Tail hackathon. It is not endorsed by CoinGecko. Addresses are not people, activity
              “observed around activation” is not a causal effect, and nothing here is financial advice. No wallet connection, no cookies, no tracking.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <NavLink to="/method">Method, limitations and privacy</NavLink>
            {health.data ? <span className="tag">{health.data.version}</span> : null}
          </div>
        </div>
      </footer>
    </>
  )
}
