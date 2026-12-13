import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import Home from './pages/Home'
import Study from './pages/Study'
import EventPage from './pages/Event'
import Guess from './pages/Guess'
import Method from './pages/Method'
import { useApi } from './components/Shared'

export default function App() {
  const health = useApi<{ mode: string; version: string }>('/health')
  const loc = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  return (
    <>
      <a className="sr" href="#main">Skip to content</a>
      {health.data?.mode === 'fixture' && <div className="banner" role="note">SYNTHETIC TEST DATA · every token, address and number on this page is invented</div>}
      <header className="site">
        <div className="wrap">
          <NavLink to="/" className="brand">Listed</NavLink>
          <nav aria-label="Main">
            <NavLink to="/" end>The study</NavLink>
            <NavLink to="/guess">Guess the listing</NavLink>
            <NavLink to="/method">Method</NavLink>
          </nav>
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
        <div className="wrap">
          <p>
            <a href="https://www.coingecko.com/en/api?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">Powered by CoinGecko API</a>
            {' · '}on-chain data powered by <a href="https://www.geckoterminal.com/?utm_source=listed&utm_medium=referral" target="_blank" rel="noopener">GeckoTerminal</a>
            {' · '}transactions checked against Solana mainnet.
          </p>
          <p>
            Listed is an independent research tool built for the Long Tail hackathon. It is not endorsed by CoinGecko. Addresses are not people, activity
            “observed around activation” is not a causal effect, and nothing here is financial advice. No wallet connection, no cookies, no tracking.{' '}
            <NavLink to="/method">Method, limitations and privacy</NavLink>{health.data ? <> · {health.data.version}</> : null}
          </p>
        </div>
      </footer>
    </>
  )
}
