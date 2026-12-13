import { Link } from 'react-router-dom'
import { Credit, useApi } from '../components/Shared'

const SECTIONS = [
  { id: 'short', label: 'In short' },
  { id: 'event', label: 'What counts as a listing' },
  { id: 'windows', label: 'The days we compare' },
  { id: 'delta', label: 'How we count buyers' },
  { id: 'repeat', label: 'Who came back' },
  { id: 'selling', label: 'Selling and other measures' },
  { id: 'uncertainty', label: 'How sure are we?' },
  { id: 'comparisons', label: 'Sanity checks' },
  { id: 'limits', label: 'What this cannot tell you' },
  { id: 'solana', label: 'How Solana is used' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'corrections', label: 'Corrections' },
]

export default function Method() {
  const h = useApi<{ version: string; mode: string }>('/health')
  return (
    <div className="method-layout">
      <header className="hero-panel method-intro">
        <p className="kicker">Methodology</p>
        <h1>How Listed measures a listing</h1>
        <p className="dek">When a Solana token gets listed on CoinGecko, has the rush of buying already happened? Here’s what we count, how we check the result, and where the data has limits.</p>
      </header>

      <nav className="method-toc" aria-label="On this page">
        <h3>On this page</h3>
        <ul>
          {SECTIONS.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.label}</a></li>)}
        </ul>
      </nav>

      <article className="card prose">
        <h2 id="short">In short</h2>
        <ul>
          <li>We take the 200 coins CoinGecko added most recently and keep the Solana tokens with full trading data.</li>
          <li>For each token we count how many different wallets bought it in the 24 hours before the listing and in the 24 hours after.</li>
          <li>We compare the two days. Every token counts the same, however big it is.</li>
          <li>A wallet is not a person, and a change around a listing is not proof the listing caused it.</li>
          <li>Any number on a token’s page can be opened to see how it was worked out, and sample trades are checked on Solana itself.</li>
        </ul>

        <h2 id="event">What counts as a listing</h2>
        <p>A <strong>listing</strong> is the exact second CoinGecko says it added a coin (the <code>activated_at</code> field in its list of newly added coins). It is not when the token was created, launched or listed on an exchange, and it is not when anyone first noticed it. Each coin is tied to one exact Solana token address using CoinGecko’s own records. We never match tokens by name or ticker, because those are not unique.</p>

        <h2 id="windows">The days we compare</h2>
        <ul>
          <li><strong>The day before (A):</strong> the 24 hours up to the listing. <strong>The day after (B):</strong> the 24 hours from the listing. <strong>The second day (C):</strong> the 24 hours after that.</li>
          <li>All times are UTC and measured from the exact listing second.</li>
          <li>A day is used only if we could read every one of its trades and every trade passed our checks. If a token has too many trades to read in full, fails a check or shows no trades, we label it and leave it out. We never estimate.</li>
        </ul>

        <h2 id="delta">How we count buyers</h2>
        <p>A <strong>buy</strong> is any trade in which a wallet received exactly this token. For each day we count the number of different wallets with at least one buy, across every trading pool. A wallet that buys ten times is counted once. The main result for each token is:</p>
        <p className="formula">Δ = |B| − |A|</p>
        <p>In words: buying wallets the day after, minus buying wallets the day before. The study then reports the change for the typical token (the median: half the tokens are above it and half below), the range covering the middle half of tokens, and how many tokens went up, down or stayed level.</p>

        <h2 id="repeat">Who came back (next day, a week later, two weeks later)</h2>
        <p className="formula">F = B ∖ A (bought on listing day, not the day before) · R = F ∩ a later day · rate = |R| / |F|</p>
        <p>In words: take the wallets that bought on listing day but not the day before, and see what share of them bought again on the second day, on day 7 and on day 14. “New” means the wallet did not buy in the previous 24 hours; it may have bought earlier than that. This measures buying again, not still holding. When we add all wallets together, a wallet that bought two tokens is counted once for each.</p>

        <h2 id="selling">Selling and other measures</h2>
        <ul>
          <li><strong>Earlier buyers who sold (“sell the news”):</strong> the share of wallets that bought the day before the listing and sold at least once on listing day. Formula: <code>|Buyers_A ∩ Sellers_B| / |Buyers_A|</code>. Selling once does not mean the wallet sold everything.</li>
          <li><strong>The hour-by-hour curve:</strong> for each token, buying wallets per hour from two days before to two days after the listing. In the “compared with normal” view, each token’s hours are divided by its own average hour in the day before the listing, so a small token counts as much as a big one.</li>
          <li><strong>Biggest buyers and exchanges:</strong> the share of buying dollars that came from the single biggest and the five biggest buying wallets. We only show it when there are at least five buyers and every buy has a dollar value. Trades are matched to exchanges using the trading pools visible today; anything we cannot match is grouped as “other”.</li>
          <li><strong>Number of holders:</strong> when CoinGecko’s beta <code>holders_chart</code> data is available, we compare the last daily holder count before the listing with the first one at least a day after.</li>
        </ul>

        <h2 id="uncertainty">How sure are we?</h2>
        <ul>
          <li>With fewer than 5 tokens we only show them one by one. With 5 to 19 we describe what we see but give no margin of error. With at least 20 tokens from at least 10 different issuers, we give a 95% margin of error for the typical change. It comes from re-drawing the sample 2,000 times, keeping tokens from the same issuer together (a “cluster bootstrap”, fixed starting seed 1729).</li>
          <li>That margin of error only covers the luck of which tokens happened to be in the sample. It cannot fix a biased sample or a flawed measure, and a range that includes zero does not prove nothing changed.</li>
          <li>We also remove each token in turn and recompute, to show whether one token alone drives the result.</li>
        </ul>

        <h2 id="comparisons">Sanity checks</h2>
        <ul>
          <li><strong>Was listing day unusual?</strong> We repeat the same count for the same tokens three days earlier, on days that do not overlap the ones above. If an ordinary day shows a similar change, listing day was not special.</li>
          <li><strong>Similar tokens listed later.</strong> For each token we look for up to three tokens that CoinGecko listed later and that looked alike beforehand (trading age, dollars traded, buyers, price move), and measure them over the same hours. We lock in what “alike” means before looking at any results. All of these tokens did eventually get listed, so this is not a fair test of cause, and we make no such claim.</li>
        </ul>

        <h2 id="limits">What this cannot tell you</h2>
        <ul>
          <li><strong>Wallets are not people.</strong> Trading bots, routing services and people with several wallets all distort the count. Two switches in the full report help: one ignores trades that buy and sell the token at once, the other ignores buys under $1 or $10.</li>
          <li><strong>It is not every listing.</strong> The sample is the 200 coins CoinGecko added most recently when the study ran. Very busy tokens with too many trades to read in full are left out, and we say how many.</li>
          <li><strong>Nothing here proves cause.</strong> Tokens often get listed because they are already busy. Listed describes what happened around a listing, not what the listing did.</li>
          <li><strong>Dollars traded</strong> counts buys and sells together, and a trade routed through several pools can be counted more than once. <strong>Price</strong> compares the middle trade price in the hour before the listing with the hour a day later, and needs at least three prices in each.</li>
          <li>How long a token has been trading is judged from the trading pools visible today, so pools that have since disappeared are missed.</li>
        </ul>

        <h2 id="solana">How Solana is used</h2>
        <p>Every count is built from trades on Solana’s decentralised exchanges. For each token we pick one buy from the day before, one from the day after and one by a returning wallet, and look each up directly on the Solana blockchain. We confirm that the trade went through, that it is the same trade, and that it involved this token, and we say whether the wallet received the token itself or only paid for the trade. Each checked trade links to Solana Explorer so you can see it yourself.</p>

        <h2 id="privacy">Privacy and unchanging reports</h2>
        <ul>
          <li>You never connect a wallet. There are no accounts, cookies or analytics.</li>
          <li>We never store or show wallet addresses as they are. They are scrambled with a secret key, kept only in a private working store, and refreshed or deleted within 24 hours. They never appear in pages, downloads or the API.</li>
          <li>A published study is never edited. Each one carries a fingerprint (a SHA-256 digest) that would change if its data did, and stays available for seven days so links keep working. You can follow new studies with the <a href="/feed.xml" target="_blank" rel="noopener">feed</a> or browse <Link to="/history">earlier studies</Link>.</li>
        </ul>

        <h2 id="corrections">Corrections and version</h2>
        <p>The counts, labels and comparisons are worked out by Listed; they are not CoinGecko’s own figures. If a number looks wrong, the token’s page shows what went into it, where the data came from and the exact time range, so anyone can redo it. Release {h.data?.version ?? ''}{h.data?.mode === 'fixture' ? ' · running on invented test data' : ''}.</p>
        <Credit />
        <div className="actions" style={{ marginBottom: 0 }}>
          <Link className="btn ghost" to="/">← Back to the study</Link>
        </div>
      </article>
    </div>
  )
}
