import { DRAFT_TAG_OPTIONS } from '../types/campaign'
import { useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  ChevronDown,
  FileText,
  Image,
  LoaderCircle,
  Plus,
  Save,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Undo2,
  Layers,
} from 'lucide-react'
import { BRAND_ID, message, post, request } from '../lib/api'
import type { BrandProfileData } from '../RulebookPanel'
import type { ImageAuditData } from '../types/imageAudit'
import Modal from '../ui/Modal'
import ArtworkEditor from './ArtworkEditor'
import Report from './Report'
import { blank, examples, readDraft, saveBody, type Detail, type Draft, type CopyAudit } from './draft'

type Props = {
  id?: string
  markDirty: (value: boolean) => void
  token: string
  brand: BrandProfileData | null
  startBlank: boolean
  image: boolean
  notify: (s: string) => void
}
const path = (id: string) => '/api/submissions/' + encodeURIComponent(id)
export default function Studio({ id, markDirty, token, brand, startBlank, image, notify }: Props) {
  const navigate = useNavigate()
  const [item, setItem] = useState<Detail>()
  const [draft, setDraft] = useState<Draft>(() =>
    startBlank || id || image || BRAND_ID !== 'brandflight-demo' ? blank : { ...blank, ...examples[0] },
  )
  const [undo, setUndo] = useState<string>()
  const [error, setError] = useState('')
  const [job, setJob] = useState('')
  const [history, setHistory] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const report = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const alive = useRef(true)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const within = id
      ? currentLocation.pathname === nextLocation.pathname
      : ['/audit/text', '/audit/image'].includes(nextLocation.pathname)
    return !within && dirty.current
  })
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    const { signal } = controller
    if (id)
      request<{ submission: Detail }>(path(id), { signal }, token)
        .then(({ submission }) => {
          if (signal.aborted) return
          if (!['DRAFT', 'CHANGES_REQUESTED'].includes(submission.status))
            throw new Error('This campaign is no longer editable.')
          setItem(submission)
          setDraft(readDraft(submission))
        })
        .catch((e) => {
          if (!signal.aborted) setError(message(e))
        })
    function warn(e: BeforeUnloadEvent) {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      alive.current = false
      controller.abort()
      dirty.current = false
      markDirty(false)
      window.removeEventListener('beforeunload', warn)
    }
  }, [markDirty, id, token])
  if (id && !item)
    return error ? (
      <>
        <p className="alert" role="alert">
          {error}
        </p>
        <button onClick={() => navigate('/submissions')}>Back to campaigns</button>
      </>
    ) : (
      <p className="loading" role="status">
        Opening campaign…
      </p>
    )
  const { artwork: art, content, title, tags } = draft
  const brandProfileId = item?.brandProfileId ?? BRAND_ID
  const busy = !!job
  function update(changes: Partial<Draft>) {
    dirty.current = true
    markDirty(true)
    setError('')
    setDraft((prev) => ({ ...prev, ...changes }))
  }
  function edit(value: string, canUndo = false) {
    if (value.length > 20000) {
      setError('The revised copy exceeds 20,000 characters. Shorten it first.')
      return
    }
    setUndo(canUndo ? content : undefined)
    update({ content: value, audit: undefined })
  }
  function changeTab(toImage: boolean) {
    if (toImage === image || busy) return
    setError('')
    navigate(
      id
        ? '/submissions/' + encodeURIComponent(id) + '/edit' + (toImage ? '?view=image' : '')
        : toImage
          ? '/audit/image'
          : '/audit/text',
      { replace: true },
    )
  }
  function reset(index?: number) {
    if (id) {
      navigate('/audit/text', { state: { blank: true } })
      return
    }
    if (dirty.current && !confirm('Replace this draft and its artwork?')) return
    setDraft(index === undefined ? blank : { ...blank, ...examples[index] })
    setUndo(undefined)
    setError('')
    dirty.current = false
    changeTab(false)
  }
  async function run(action: 'save' | 'audit' | 'refine') {
    if (busy) return
    setJob(action)
    setError('')
    try {
      if (action === 'save') {
        if (!title.trim() || !content.trim()) throw new Error('Add a campaign name and copy before saving.')
        if (art.file && !art.asset)
          throw new Error('Run the artwork audit to upload this image, or remove it before saving.')
        await request(
          id ? path(id) : '/api/submissions',
          {
            method: id ? 'PATCH' : 'POST',
            body: JSON.stringify(saveBody(draft, brandProfileId, item?.updatedAt)),
          },
          token,
        )
        if (!alive.current) return
        dirty.current = false
        markDirty(false)
        notify('Draft saved.')
        navigate('/submissions', { replace: true })
        return
      }
      if (action === 'refine') {
        const { refinedContent } = await post<{ refinedContent: string }>(
          '/api/audit/refine',
          { brandProfileId, content },
          token,
        )
        if (!alive.current) return
        if (refinedContent === content) {
          notify('No changes suggested.')
          return
        }
        edit(refinedContent, true)
        return
      }
      if (image) {
        const form = new FormData()
        form.set('brandProfileId', brandProfileId)
        form.set('altText', art.alt.trim())
        form.set('privacyAcknowledged', String(art.consent))
        if (art.file) form.set('image', art.file)
        else if (id) form.set('submissionId', id)
        const result = await post<ImageAuditData>('/api/audit/image', form, token)
        if (!alive.current) return
        update({ artwork: { ...art, report: result, asset: result.asset } })
      } else {
        const audit = await post<CopyAudit>('/api/audit', { brandProfileId, content }, token)
        if (!alive.current) return
        update({ audit })
      }
      if (report.current && report.current.getBoundingClientRect().top > window.innerHeight / 2)
        report.current?.scrollIntoView({
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        })
      report.current?.focus({ preventScroll: true })
    } catch (e) {
      if (alive.current) setError(message(e))
    } finally {
      if (alive.current) setJob('')
    }
  }
  const words = content.trim().match(/\S+/g)?.length ?? 0
  return (
    <>
      <header className="spread studio-head">
        <div>
          <h1>{id ? 'Edit campaign' : 'Campaign studio'}</h1>
          <p>Check your text and images against brand rules.</p>
        </div>
        <div className="line">
          {!id && brandProfileId === 'brandflight-demo' && (
            <label className="examples">
              <Layers />
              Examples
              <ChevronDown />
              <select
                aria-label="Load example"
                disabled={busy}
                value=""
                onChange={(e) => reset(Number(e.target.value))}
              >
                <option disabled value="">
                  Choose an example
                </option>
                {examples.map((ex, i) => (
                  <option key={i} value={i}>
                    {ex.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => reset()} disabled={busy}>
            <Plus />
            New draft
          </button>
        </div>
      </header>
      {!!item?.comments.length && (
        <button className="feedback-link" onClick={() => setHistory(true)}>
          Discussion ({item.comments.length}) · {item.status.replaceAll('_', ' ')}
        </button>
      )}
      {history && (
        <Modal title="Campaign discussion" close={() => setHistory(false)}>
          <div className="stack">
            {item?.comments.map((c) => (
              <article key={c.id}>
                <strong>
                  {c.author?.name || 'Team'} · {c.author?.role}
                </strong>
                <pre>{c.body}</pre>
              </article>
            ))}
          </div>
        </Modal>
      )}
      <div className="workbench">
        <section className="surface composer">
          <fieldset disabled={busy}>
            <div className="tabs">
              <button aria-pressed={!image} onClick={() => changeTab(false)}>
                <FileText />
                Copy
              </button>
              <button aria-pressed={image} onClick={() => changeTab(true)}>
                <Image />
                Artwork{(art.asset || art.file) && <span className="dot" />}
              </button>
            </div>
            <div className="compose-body" key={image ? 'image' : 'copy'}>
              <div className="meta-fields">
                <label>
                  Campaign name
                  <input
                    maxLength={160}
                    placeholder="Give your campaign a name"
                    value={title}
                    onChange={(e) => update({ title: e.target.value })}
                  />
                </label>
                <label>
                  Channel
                  <select
                    value={tags[0] ?? ''}
                    onChange={(e) =>
                      update({ tags: [...new Set([e.target.value, ...tags.slice(1)].filter(Boolean))] })
                    }
                  >
                    <option value="">Choose</option>
                    {DRAFT_TAG_OPTIONS.map(({ value: id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {image ? (
                <ArtworkEditor art={art} busy={busy} update={(artwork) => update({ artwork })} />
              ) : (
                <div>
                  <div className="spread copy-tools">
                    <label htmlFor="copy">Campaign copy</label>
                    <div className="line">
                      {undo !== undefined && (
                        <button className="bare" onClick={() => edit(undo)}>
                          <Undo2 />
                          Undo
                        </button>
                      )}
                      <button className="bare refine" disabled={!words} onClick={() => run('refine')}>
                        {job === 'refine' ? <LoaderCircle className="spin" /> : <Sparkles />}Refine with AI
                      </button>
                    </div>
                  </div>
                  <div className="writing">
                    <textarea
                      id="copy"
                      ref={editor}
                      maxLength={20000}
                      value={content}
                      onChange={(e) => edit(e.target.value)}
                      placeholder="Paste or write your campaign copy here…"
                    />
                    <div className="spread">
                      <small>
                        {words} {words === 1 ? 'word' : 'words'}
                      </small>
                      <small>{content.length.toLocaleString('en-US')} / 20,000</small>
                    </div>
                  </div>
                  <small className="privacy">
                    <ShieldCheck />
                    We hide detected personal details before AI review.
                  </small>
                </div>
              )}
              {error && (
                <p role="alert" className="alert">
                  {error}
                </p>
              )}
            </div>
            <footer className="spread">
              <button onClick={() => run('save')}>
                {job === 'save' ? <LoaderCircle className="spin" /> : <Save />}Save draft
              </button>
              <button
                className="primary"
                onClick={() => run('audit')}
                disabled={image ? !art.consent || (!art.asset && !art.file) : !words}
              >
                {job === 'audit' ? <LoaderCircle className="spin" /> : <ScanLine />}
                {job === 'audit' ? 'Checking…' : 'Run audit'}
              </button>
            </footer>
          </fieldset>
        </section>
        <div className="report-anchor" tabIndex={-1} ref={report}>
          <Report
            key={String(image)}
            draft={draft}
            running={job === 'audit'}
            image={image}
            id={id}
            token={token}
            notify={notify}
            replace={(next) => {
              if (!busy) edit(next, true)
            }}
            locate={(span) => {
              const pos = content.indexOf(span)
              editor.current?.focus()
              editor.current?.setSelectionRange(pos, pos + span.length)
            }}
          />
        </div>
      </div>
      {brand && (
        <details className="surface guide">
          <summary>
            <BookOpen />
            Brand reference <small>{brand.name}</small>
            <ChevronDown />
          </summary>
          <div>
            {(image
              ? brand.rules.filter((r) => ['VISUAL', 'ACCESSIBILITY'].includes(r.category))
              : brand.rules.filter((r) => !['VISUAL', 'ACCESSIBILITY'].includes(r.category))
            )
              .filter((r) => r.isActive)
              .map((r) => (
                <article key={r.id}>
                  <strong>
                    {r.ruleCode} · {r.title}
                  </strong>
                  <p>{r.description}</p>
                </article>
              ))}
            {!image &&
              brand.facts
                .filter((f) => f.isActive)
                .map((f) => (
                  <article key={f.id}>
                    <strong>
                      {f.factCode} · {f.sourceLabel}
                    </strong>
                    <p>{f.claim}</p>
                  </article>
                ))}
          </div>
        </details>
      )}
      {blocker.state === 'blocked' && (
        <Modal title="Discard unsaved changes?" close={() => blocker.reset()}>
          <div className="stack">
            <p>Your edits and any unsaved audit results will be lost.</p>
            <div className="actions">
              <button onClick={() => blocker.reset()}>Keep editing</button>
              <button className="primary" onClick={() => blocker.proceed()}>
                Discard changes
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
