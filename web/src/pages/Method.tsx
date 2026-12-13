import { Link } from 'react-router-dom'
import { Credit, useApi } from '../components/Shared'

const SECTIONS = [
  { id: 'event', label: 'The event' },
  { id: 'windows', label: 'The windows' },
  { id: 'delta', label: 'Buying addresses' },
  { id: 'repeat', label: 'Repeat buying' },
  { id: 'uncertainty', label: 'Uncertainty' },
  { id: 'comparisons', label: 'Comparisons' },
  { id: 'limits', label: 'Limitations' },
  { id: 'solana', label: 'How Solana is used' },
  { id: 'privacy', label: 'Privacy & data' },
  { id: 'corrections', label: 'Corrections' },
]

export default function Method() {
  const h = useApi<{ version: string; mode: string }>('/health')
  return (
    <div className="method-layout">
      <aside className="method-toc" aria-label="On this page">
        <h3>On this page</h3>
        <ul>
          {SECTIONS.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.label}</a></li>)}
        </ul>
      </aside>

      <article className="card prose" style={{ margin: 0, maxWidth: 'none' }}>
        <p className="kicker"><span className="kicker-pill">Method, limitations and privacy</span></p>
        <h1>How Listed measures a listing</h1>
        <p className="dek">Listed asks one question: when a Solana token appears on CoinGecko, has the buying rush already happened, and which addresses buy again the next day? Everything below is what the numbers do and do not mean.</p>

        <h2 id="event">The event</h2>
        <p>An <strong>activation</strong> is the Unix second CoinGecko returns as <code>activated_at</code> in its list of the 200 most recently added coins. It is not the mint’s creation time, a token launch, an exchange listing or the moment anyone first saw the token. Each coin is tied to one exact, case-sensitive Solana mint through CoinGecko’s platform map; names and tickers are never used to match.</p>

        <h2 id="windows">The windows</h2>
        <ul>
          <li><strong>A</strong> = [T − 24h, T): the day before. <strong>B</strong> = [T, T + 24h): the day after. <strong>C</strong> = [T + 24h, T + 48h): the second day.</li>
          <li>Starts are inclusive and ends exclusive, in UTC, anchored on the exact activation second.</li>
          <li>A window is used only when every page of its trade history was read to the provider’s final cursor and every row passed validation. A window that hits the page budget, fails a check or returns nothing is labelled and left out rather than estimated.</li>
        </ul>

        <h2 id="delta">Buying addresses</h2>
        <p>A <strong>buy</strong> is a reported swap leg whose received token is exactly the studied mint. For each window Listed counts the distinct transaction senders with at least one buy, across every pool. The headline measure per token is</p>
        <p className="formula">Δ = |B| − |A|</p>
        <p>Each mint gets one vote. The study reports the median of the per-token changes, the middle 50%, and how many tokens rose, fell or tied, always with the number of tokens.</p>

        <h2 id="repeat">Repeat buying</h2>
        <p className="formula">F = B ∖ A (bought on day one, absent the day before) · R = F ∩ C · rate = |R| / |F|</p>
        <p>“New” means absent during the prior 24 hours, not a first-ever purchase. The rate measures buying again, not continued holding. The pooled figure counts address–token pairs, so one address in two tokens counts twice.</p>

        <h2 id="uncertainty">Uncertainty</h2>
        <ul>
          <li>Below 5 tokens only individual cases are shown. From 5 to 19 the study is a descriptive pilot with no interval. From 20 tokens and 10 issuer clusters, a 95% interval for the median comes from 2,000 cluster-bootstrap draws (seed 1729).</li>
          <li>The interval describes sample variability only. It cannot fix selection or measurement bias, and spanning zero does not prove “no change”.</li>
          <li>A leave-one-token-out range shows whether a single token drives the result.</li>
        </ul>

        <h2 id="comparisons">Comparisons</h2>
        <ul>
          <li><strong>Timing check.</strong> The same calculation is repeated for the same tokens 72 hours earlier, on windows that never overlap A or B. A similar jump there weakens the idea that activation day was unusual.</li>
          <li><strong>Later-listed peers.</strong> Up to three tokens that CoinGecko activated later are matched on pre-event pool age, volume, buyers and price move, then measured over the same hours. Peer features are frozen before any outcome is fetched. They are selected on eventually being listed, which is disclosed, and no causal claim is made.</li>
        </ul>

        <h2 id="limits">Limitations</h2>
        <ul>
          <li><strong>Addresses are not people.</strong> A router, a bot or one person with several wallets distorts sender counts. A robustness switch drops transactions that both buy and sell the token; a dust switch ignores buys under $1 or $10.</li>
          <li><strong>The sample is the rolling list of the latest 200 activations</strong> at the run time. It is not every historical listing, and very busy tokens whose trade history exceeds the page budget are excluded and counted.</li>
          <li><strong>Nothing here is causal.</strong> Tokens are often listed because they are already active. Listed describes activity observed around activation.</li>
          <li><strong>Volume</strong> is gross observed swap volume; multi-hop trades can add more than one leg. <strong>Price</strong> uses the median of the token’s own trade prices in two one-hour windows and needs at least three prices in each.</li>
          <li>Pool age comes from pools visible today, which is a survivor-biased proxy.</li>
        </ul>

        <h2 id="solana">How Solana is used</h2>
        <p>Every count is built from Solana DEX swap legs. For each token, one buy from the day before, one from the day after and one by a repeat sender are fetched from Solana mainnet by signature at finalized commitment. Listed confirms the transaction succeeded, the signature matches and the studied mint appears in its token balances, and reports whether the sender directly received the token or is only a fee-payer proxy. Each checked transaction links to Solana Explorer.</p>

        <h2 id="privacy">Privacy and data handling</h2>
        <ul>
          <li>No wallet connection, accounts, cookies or analytics.</li>
          <li>Sender addresses are stored only as keyed hashes in a private working cache that is refreshed or deleted within 24 hours. They never appear in pages, exports or the API.</li>
          <li>Published studies are immutable and expire with their inputs. An expired link says so and is never relabelled with newer data.</li>
        </ul>

        <h2 id="corrections">Corrections and version</h2>
        <p>Counts, labels and comparisons are computed by Listed and are not CoinGecko fields. If a number looks wrong, the token page shows its operands, source endpoint and time range so it can be reproduced. Release {h.data?.version ?? ''}{h.data?.mode === 'fixture' ? ' · running on synthetic test data' : ''}.</p>
        <Credit />
        <div className="actions" style={{ marginBottom: 0 }}>
          <Link className="btn ghost" to="/">← Back to the study</Link>
        </div>
      </article>
    </div>
  )
}
