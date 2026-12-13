import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import type { ArchiveView } from '../api/client'
import { day, int, pct, stamp } from '../api/format'
import { Credit, Delta, Loading, Problem, useApi } from '../components/Shared'

export default function History() {
  const res = useApi<ArchiveView>('/studies')
  useEffect(() => { document.title = 'Listed · Earlier studies' }, [])
  if (res.error) return <Problem error={res.error} retry={res.retry} />
  if (!res.data) return <Loading what="earlier studies" />
  const d = res.data

  return (
    <>
      <section className="hero-panel">
        <p className="kicker">
          <Link to="/">Listed</Link> <span>/</span> <span>Earlier studies</span>
        </p>
        <h1>Earlier studies</h1>
        <p className="dek">
          Each study is frozen when it is published and never edited afterwards, so a link you shared keeps showing the same numbers. Each one carries a fingerprint that would change if the data did.
        </p>
        <div className="actions" style={{ marginBottom: 0 }}>
          <Link className="btn" to="/">Open the latest study</Link>
          <a className="btn ghost" href="/feed.xml" target="_blank" rel="noopener">Get new studies by feed</a>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 style={{ marginTop: 0 }}>Studies you can still open ({int(d.count)})</h2>
            <p className="small muted" style={{ margin: 0 }}>{d.mode === 'fixture' ? 'Running on test data. ' : ''}We keep up to the 12 most recent studies. Each stays available for seven days.</p>
          </div>
        </div>

        {d.studies.length === 0 ? (
          <p className="muted">No study has been published yet.</p>
        ) : (
          <ul className="archive-list">
            {d.studies.map((s, idx) => (
              <li key={s.publication_id} className="archive-entry">
                <div className="archive-date">
                  <time dateTime={new Date(s.as_of * 1000).toISOString()}>{stamp(s.as_of)}</time>
                  {idx === 0 && <span className="tag ok">Latest study</span>}
                </div>
                <h3><Link to={`/study/${s.publication_id}`}>{s.headline} <span aria-hidden="true">↗</span></Link></h3>
                <p className="meta">Tokens listed {day(s.sample_earliest)} to {day(s.sample_latest)}</p>
                <dl className="archive-metrics">
                  <div><dt>Tokens</dt><dd>{int(s.n)}</dd></div>
                  <div><dt>More / fewer buyers</dt><dd><span className="pos">{int(s.higher)}</span> / <span className="neg">{int(s.lower)}</span></dd></div>
                  <div><dt>Typical change</dt><dd><Delta v={s.median} /></dd></div>
                  <div><dt>Came back next day</dt><dd>{pct(s.repeat_pooled_rate, 1)}</dd></div>
                  <div><dt>Earlier buyers who sold</dt><dd>{pct(s.exit_median_rate, 1)}</dd></div>
                </dl>
                <p className="small muted archive-fingerprint">Fingerprint <code title={s.digest}>{s.digest}</code></p>
              </li>
            ))}
          </ul>
        )}
        <Credit />
      </section>
    </>
  )
}
