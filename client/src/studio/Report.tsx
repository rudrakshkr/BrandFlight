import { imageIssues } from '../lib/imageAuditCopy'
import { useState } from 'react'
import {
  ListChecks,
  SpellCheck,
  ScanText,
  AudioLines,
  Palette,
  Contrast,
  Image,
  CheckCircle2,
  Crosshair,
  Flag,
  Copy,
} from 'lucide-react'
import Flight from '../ui/Flight'
import Modal from '../ui/Modal'
import ImageTextContrastReport from '../ImageTextContrastReport'
import { post, message } from '../lib/api'
import type { Draft, Finding } from './draft'

const copyChecks = [
  [SpellCheck, 'Brand wording', 'Flag restricted words and phrases'],
  [ScanText, 'Claims & facts', 'Compare numbers with approved facts'],
  [AudioLines, 'Tone of voice', 'Check the writing against brand guidance'],
] as const
const artChecks = [
  [Palette, 'Brand palette', 'Compare image colors with brand colors'],
  [Contrast, 'Text contrast', 'Check whether text is easy to read'],
  [Image, 'Logo & alt text', 'Review logo use and image descriptions'],
] as const
function Override({
  finding,
  id,
  token,
  close,
  done,
}: {
  finding: Finding
  id: string
  token: string
  close: () => void
  done: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const prefix = [
    'OVERRIDE REQUEST',
    'Rule(s): ' + (finding.ruleCode || finding.category),
    'Finding: ' + finding.title,
    'Flagged evidence: ' + (finding.evidence || '—').slice(0, 450),
    'Creator justification: ',
  ].join('\n')
  return (
    <Modal title="Request an exception" busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget),
            reason = String(data.get('reason')).trim()
          if (reason.length < 15) {
            setError('Write at least 15 characters.')
            return
          }
          setBusy(true)
          try {
            await post(
              '/api/submissions/' + encodeURIComponent(id) + '/comments',
              { body: prefix + reason, overrideReasonCategory: data.get('category') },
              token,
            )
            done()
          } catch (err) {
            setError(message(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <strong>{finding.title}</strong>
        <label>
          Reason
          <select name="category">
            <option value="FALSE_POSITIVE">False positive</option>
            <option value="CHANNEL_EXCEPTION">Channel exception</option>
            <option value="RULE_UNCLEAR">Unclear rule</option>
          </select>
        </label>
        <label>
          Explain your reasoning
          <textarea
            required
            minLength={15}
            maxLength={Math.max(15, 2000 - prefix.length)}
            name="reason"
            placeholder="What should the reviewer know?"
          />
        </label>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          Send to discussion
        </button>
      </form>
    </Modal>
  )
}
interface Props {
  draft: Draft
  image: boolean
  running: boolean
  locate: (span: string) => void
  replace: (content: string) => void
  id?: string
  token: string
  notify: (s: string) => void
}
export default function Report({ draft, image, running, locate, replace, id, token, notify }: Props) {
  const [selected, setSelected] = useState<Finding>()
  const art = image ? draft.artwork.report : undefined
  const audit = image ? undefined : draft.audit
  const result = art || audit
  const checks = image ? artChecks : copyChecks
  const partial = audit && audit.semanticStatus !== 'completed'
  const logo = art?.logoVerification
  const findings: Finding[] =
    audit?.findings ?? imageIssues(art).map((f) => ({ ...f, originalSpan: null, suggestedSpan: null }))
  const count = findings.length
  return (
    <section className="surface report" aria-label="Audit report" aria-busy={running}>
      <header className="spread">
        <h2 className="line">
          <ListChecks />
          Audit report
        </h2>
        <span className={'tag ' + (running ? '' : !result ? 'neutral' : partial || count ? 'warn' : '')}>
          {running
            ? 'Checking…'
            : !result
              ? 'Pending'
              : partial
                ? 'Partial'
                : count
                  ? count + ' flagged'
                  : 'Complete'}
        </span>
      </header>
      {running || !result ? (
        <div className="pending">
          <div className="vista">
            <Flight />
          </div>
          <div className="plan">
            <h3>{running ? 'Running your audit…' : 'What we’ll check'}</h3>
            {checks.map(([Icon, title, text]) => (
              <div className="check-row" key={title}>
                <span className="tile">
                  <Icon />
                </span>
                <div>
                  <strong>{title}</strong>
                  <small>{text}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="results">
          {partial && (
            <p className="notice">AI review was unavailable. Run the copy audit again before submitting.</p>
          )}
          {!!audit?.privacy?.totalUniqueValues && (
            <p className="info-note">
              Personal details masked for AI review ·{' '}
              {audit.privacy.categories.map((c) => c.type + ' × ' + c.count).join(', ')}
            </p>
          )}
          {!count && (
            <strong className="line">
              <CheckCircle2 />
              {partial ? 'No rule matches' : 'No issues flagged'}
            </strong>
          )}
          {findings.map((f, i) => {
            const span = f.originalSpan || f.evidence || ''
            const found = !image && span && draft.content.includes(span)
            const unique = found && draft.content.indexOf(span) === draft.content.lastIndexOf(span)
            return (
              <article key={i} className="finding">
                <div className="line">
                  <span
                    className={
                      'tag ' +
                      (f.severity === 'ERROR' ? 'bad' : f.severity === 'WARNING' ? 'warn' : 'neutral')
                    }
                  >
                    {f.severity === 'ERROR'
                      ? f.title === 'Image alt text is missing'
                        ? 'Blocked'
                        : 'High risk'
                      : f.severity === 'WARNING'
                        ? 'Warning'
                        : 'Info'}
                  </span>
                  <code>{f.ruleCode || f.category}</code>
                </div>
                <h3>{f.title}</h3>
                <p>{f.message}</p>
                {f.evidence && <blockquote>{f.evidence}</blockquote>}
                {f.suggestion && <p>{f.suggestion}</p>}
                {unique && f.suggestedSpan && (
                  <p>
                    <b>Replace with</b> · “{f.suggestedSpan}”
                  </p>
                )}
                {f.confidence && (
                  <small>
                    {/^(low|medium|high)$/i.test(f.confidence) ? `${f.confidence} confidence` : f.confidence}
                  </small>
                )}
                <div className="line">
                  {found && (
                    <button onClick={() => locate(span)}>
                      <Crosshair />
                      Locate
                    </button>
                  )}
                  {unique && f.suggestedSpan && (
                    <button onClick={() => replace(draft.content.replace(span, () => f.suggestedSpan!))}>
                      Apply suggestion
                    </button>
                  )}
                  {f.suggestion && (
                    <button
                      className="bare"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(f.suggestion!)
                          notify('Suggestion copied.')
                        } catch {
                          notify('Clipboard unavailable. Select the suggestion to copy it.')
                        }
                      }}
                    >
                      <Copy />
                      Copy tip
                    </button>
                  )}
                  {id && (
                    <button className="bare" onClick={() => setSelected(f)}>
                      <Flag />
                      Request exception
                    </button>
                  )}
                </div>
              </article>
            )
          })}
          {!!count && !id && <small>Save and reopen this draft to request an exception.</small>}
          {art && (
            <>
              <details className="audit-details">
                <summary>Image and color details</summary>
                <div className="stack">
                  <p>
                    {art.image.name} · {art.image.width} × {art.image.height} px · {art.image.altTextLength}{' '}
                    alt text characters
                  </p>
                  {(['dominantColors', 'approvedColors'] as const).map((k) => (
                    <div key={k}>
                      <strong>{k === 'dominantColors' ? 'Detected' : 'Approved'} colors</strong>
                      <div className="line">
                        {art.image[k].map((color, i) => (
                          <span key={i} className="swatch">
                            <i style={{ background: color }} />
                            {color}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                  {art.image.colorAnalysis?.map((c) => (
                    <small key={c.color}>
                      {c.color} · {c.matchesPalette ? 'Matches' : 'Outside palette'} · Closest{' '}
                      {c.nearestApprovedColor ?? '—'} · Distance {c.distance ?? '—'}
                    </small>
                  ))}
                </div>
              </details>
              {logo && (
                <details className="audit-details">
                  <summary>Logo · {logo.outcome.replaceAll('_', ' ')}</summary>
                  <p>{logo.summary}</p>
                  {logo.referenceLogo && (
                    <><img key={logo.referenceLogo.secureUrl} onError={e => { e.currentTarget.hidden = true }} width="100" src={logo.referenceLogo.secureUrl} alt={logo.referenceLogo.name} /><small className="bf-logo-fallback">Logo unavailable</small></>
                  )}
                  <p>{logo.evidence.join(' ')}</p>
                  <p>{logo.suggestions.join(' ')}</p>
                </details>
              )}
              {art.image.textContrastAnalysis && (
                <details className="audit-details">
                  <summary>Text contrast details</summary>
                  <ImageTextContrastReport analysis={art.image.textContrastAnalysis} />
                </details>
              )}
            </>
          )}
        </div>
      )}
      {selected && id && (
        <Override
          finding={selected}
          token={token}
          id={id}
          close={() => setSelected(undefined)}
          done={() => {
            setSelected(undefined)
            notify('Exception request added to the discussion.')
          }}
        />
      )}
    </section>
  )
}
