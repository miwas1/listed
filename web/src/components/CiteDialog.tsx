import { useEffect, useId, useRef, useState } from 'react'

type ExportLink = { label: string; href: string; external?: boolean }

type Props = {
  triggerLabel?: string
  title: string
  plainCitation: string
  markdownCitation: string
  embedUrl: string
  embedTitle: string
  embedHeight?: number
  exports?: ExportLink[]
}

export function CiteDialog({
  triggerLabel = 'Cite & embed',
  title,
  plainCitation,
  markdownCitation,
  embedUrl,
  embedTitle,
  embedHeight = 420,
  exports = [],
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [copied, setCopied] = useState<string | null>(null)
  const embedCode = `<iframe src="${embedUrl}" title="${embedTitle.replace(/"/g, '&quot;')}" width="100%" height="${embedHeight}" style="border:1px solid #dde4ef;border-radius:12px;" loading="lazy"></iframe>`

  // Fallback for browsers without native <dialog closedby="any"> support (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    let pressedOutside = false
    const onDown = (e: PointerEvent) => { pressedOutside = outside(e) }
    const onUp = (e: PointerEvent) => { if (pressedOutside && outside(e)) dialog.close() }
    dialog.addEventListener('pointerdown', onDown)
    dialog.addEventListener('pointerup', onUp)
    return () => {
      dialog.removeEventListener('pointerdown', onDown)
      dialog.removeEventListener('pointerup', onUp)
    }
  }, [])

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key)
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1600)
    })
  }

  return (
    <>
      <button type="button" className="ghost" onClick={() => dialogRef.current?.showModal()}>
        {triggerLabel}
      </button>
      <dialog
        ref={dialogRef}
        className="cite-dialog"
        aria-labelledby={titleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onClose={() => { if (dialogRef.current) dialogRef.current.returnValue = '' }}
      >
        <div className="dialog-head">
          <h2 id={titleId} className="dialog-title">{title}</h2>
          <form method="dialog">
            <button type="submit" className="ghost" value="close" aria-label="Close this box">Close</button>
          </form>
        </div>

        <div className="dialog-body">
          <div className="cite-block">
            <div className="cite-block-head">
              <span className="small muted"><strong>To quote in plain text</strong></span>
              <button type="button" className="ghost small" autoFocus onClick={() => copy('plain', plainCitation)}>
                {copied === 'plain' ? 'Copied' : 'Copy text'}
              </button>
            </div>
            <pre className="cite-code">{plainCitation}</pre>
          </div>

          <div className="cite-block">
            <div className="cite-block-head">
              <span className="small muted"><strong>To quote in Markdown</strong></span>
              <button type="button" className="ghost small" onClick={() => copy('md', markdownCitation)}>
                {copied === 'md' ? 'Copied' : 'Copy Markdown'}
              </button>
            </div>
            <pre className="cite-code">{markdownCitation}</pre>
          </div>

          <div className="cite-block">
            <div className="cite-block-head">
              <span className="small muted"><strong>To embed on your own page</strong></span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <a className="small" href={embedUrl} target="_blank" rel="noopener">Preview ↗</a>
                <button type="button" className="ghost small" onClick={() => copy('embed', embedCode)}>
                  {copied === 'embed' ? 'Copied' : 'Copy code'}
                </button>
              </div>
            </div>
            <pre className="cite-code">{embedCode}</pre>
          </div>

          {exports.length > 0 && (
            <div className="cite-block">
              <div className="cite-block-head">
                <span className="small muted"><strong>Downloads</strong></span>
              </div>
              <div className="actions" style={{ margin: '6px 0 0' }}>
                {exports.map((ex) => (
                  <a
                    key={ex.href}
                    className="btn ghost"
                    href={ex.href}
                    {...(ex.external ? { target: '_blank', rel: 'noopener' } : {})}
                  >
                    {ex.label}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
        <span className="sr" role="status" aria-live="polite">
          {copied ? 'Copied.' : ''}
        </span>
      </dialog>
    </>
  )
}
