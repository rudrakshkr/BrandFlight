import { useCampaignPanels } from './ui/useCampaignPanels'
import { imageIssues } from './lib/imageAuditCopy'
import { request } from './lib/api'
import ReleasePassportCard, { type Passport } from './ReleasePassportCard'
import type { ImageAuditData } from './types/imageAudit'
import { useCallback, useEffect, useState, type FormEvent } from 'react'

interface ApprovedSummary {
  id: string
  title: string
  tags: string[]
  status: string
  createdAt: string
  updatedAt: string
  brandProfile?: { id: string; name: string } | null
  creator?: { id: string; name: string; email?: string; role?: string } | null
  _count: { findings: number; comments: number; revisions: number }
}

interface ApprovedComment {
  id: string
  body: string
  createdAt: string
  author?: { id: string; name: string; role: string; email?: string }
}

interface ApprovedDetail extends ApprovedSummary {
  contentText: string
  imageName: string | null
  imageAltText: string | null
  imageUrl: string | null
  imageAuditData: ImageAuditData | null
  releasePassport?: Passport | null
  comments: ApprovedComment[]
  findings: Array<{ id: string; title: string; category: string; severity: string; message: string }>
}

interface Props {
  token: string
}

function displayDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
}

export default function ApprovedCampaignsPanel({ token }: Props) {
  const [campaigns, setCampaigns] = useState<ApprovedSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { list, detail, showDetail, showList } = useCampaignPanels()
  const [selected, setSelected] = useState<ApprovedDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [opening, setOpening] = useState(false)
  const [posting, setPosting] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadCampaigns = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await request<{
        submissions?: ApprovedSummary[]
        error?: string
      }>(`/api/submissions?scope=approved`, {}, token)
      if (!Array.isArray(data?.submissions)) {
        throw new Error(data?.error ?? `Unable to load approved campaigns.`)
      }
      setCampaigns(data.submissions)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load approved campaigns.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void loadCampaigns()
    }, 0)
    return () => window.clearTimeout(timerId)
  }, [loadCampaigns])

  const openCampaign = async (item: ApprovedSummary) => {
    setSelectedId(item.id)
    setOpening(true)
    setError(null)
    setNotice(null)
    try {
      const data = await request<{
        submission?: ApprovedDetail
        error?: string
      }>(`/api/submissions/${encodeURIComponent(item.id)}`, {}, token)
      if (!data?.submission) {
        throw new Error(data?.error ?? `Unable to open campaign.`)
      }
      if (data.submission.status !== 'APPROVED') {
        throw new Error('This campaign is no longer approved. Refresh the list and try again.')
      }
      setSelected(data.submission)
      showDetail()
      setCommentText('')
    } catch (err) {
      setSelected(null)
      setError(err instanceof Error ? err.message : 'Unable to open campaign.')
    } finally {
      setOpening(false)
    }
  }

  const normalizedSearch = search.trim().toLowerCase()
  const filteredCampaigns = campaigns.filter((item) =>
    [item.title, item.brandProfile?.name ?? '', item.creator?.name ?? ''].some((value) =>
      value.toLowerCase().includes(normalizedSearch),
    ),
  )

  const postComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const body = commentText.trim()
    if (!selected || !body || posting) return
    setPosting(true)
    setError(null)
    setNotice(null)
    try {
      const data = await request<{
        comment?: ApprovedComment
        error?: string
      }>(
        `/api/submissions/${encodeURIComponent(selected.id)}/comments`,
        {
          method: 'POST',

          body: JSON.stringify({ body }),
        },
        token,
      )
      if (!data?.comment) {
        throw new Error(data?.error ?? `Unable to post comment.`)
      }
      setSelected((current) =>
        current && current.id === selected.id
          ? { ...current, comments: [...current.comments, data.comment!] }
          : current,
      )
      setCampaigns((current) =>
        current.map((item) =>
          item.id === selected.id
            ? { ...item, _count: { ...item._count, comments: item._count.comments + 1 } }
            : item,
        ),
      )
      setCommentText('')
      setNotice('Comment added to the campaign discussion.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post comment.')
    } finally {
      setPosting(false)
    }
  }

  return (
    <section className="bf-approved-page">
      <header className="bf-approved-header">
        <div>
          <h1>Approved campaigns</h1>
          <p>Check release passports and discuss approved work with your team.</p>
        </div>
        <button
          type="button"
          className="bf-btn-secondary"
          onClick={() => void loadCampaigns()}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {error && (
        <div className="bf-approved-feedback error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="bf-approved-feedback success" role="status">
          {notice}
        </div>
      )}

      <div className="bf-approved-layout">
        <aside ref={list} tabIndex={-1} className="bf-approved-list" aria-label="Approved campaigns">
          <div className="bf-approved-list-head">
            <h2>Campaigns</h2>
            <span>{filteredCampaigns.length}</span>
          </div>
          <label className="bf-approved-search">
            <span>Search approved campaigns</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Campaign, brand, or creator"
            />
          </label>
          {loading && campaigns.length > 0 && (
            <div className="bf-approved-loading-inline" role="status">
              Refreshing campaign list…
            </div>
          )}
          {loading && campaigns.length === 0 ? (
            <div
              className="bf-approved-skeleton-list"
              role="status"
              aria-live="polite"
              aria-label="Loading approved campaigns"
            >
              {Array.from({ length: 4 }, (_, index) => (
                <div className="bf-approved-skeleton-item" key={index} aria-hidden="true">
                  <span className="bf-skeleton-line short" />
                  <span className="bf-skeleton-line" />
                  <span className="bf-skeleton-line medium" />
                </div>
              ))}
            </div>
          ) : campaigns.length === 0 ? (
            <div className="bf-approved-empty">
              <strong>No approved campaigns yet</strong>
              <p>Once a Reviewer or Manager approves a campaign, it will appear here for everyone.</p>
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="bf-approved-empty">
              <strong>No matching campaigns</strong>
              <p>Try a different campaign name, brand, or creator.</p>
              <button type="button" className="bf-btn-secondary" onClick={() => setSearch('')}>
                Clear search
              </button>
            </div>
          ) : (
            filteredCampaigns.map((item) => (
              <article key={item.id} className={`bf-approved-item${selectedId === item.id ? ' active' : ''}`}>
                <button
                  type="button"
                  className="bf-approved-item-open"
                  onClick={() => void openCampaign(item)}
                  disabled={opening || posting}
                  aria-current={selectedId === item.id ? 'true' : undefined}
                >
                  <span className="bf-approved-item-top">
                    <span className="bf-approved-status">Approved</span>
                    <span className="bf-approved-date">{displayDate(item.updatedAt)}</span>
                  </span>
                  <strong>{item.title}</strong>
                  <span className="bf-approved-item-meta">
                    {item.brandProfile?.name ?? 'Brand'} · {item.creator?.name ?? 'Creator'}
                  </span>
                  <span className="bf-approved-item-counts">
                    {item._count.comments} {item._count.comments === 1 ? 'comment' : 'comments'} ·{' '}
                    {item._count.revisions} {item._count.revisions === 1 ? 'revision' : 'revisions'}
                  </span>
                </button>
              </article>
            ))
          )}
        </aside>

        <div ref={detail} tabIndex={-1} className="bf-approved-detail" aria-busy={opening}>
          {opening ? (
            <div className="bf-approved-detail-empty">
              <span className="bf-loading-spinner" aria-hidden="true" />
              <strong>Opening approved campaign…</strong>
            </div>
          ) : !selected ? (
            <div className="bf-approved-detail-empty">
              <div className="vista" />
              <h2>Select an approved campaign</h2>
              <p>Open a campaign to see its final copy, artwork and approval record.</p>
            </div>
          ) : (
            <>
              <button type="button" className="back-to-campaigns" onClick={showList}>
                ← Back to campaigns
              </button>
              <header className="bf-approved-detail-header">
                <div>
                  <span className="bf-approved-status">
                    <span aria-hidden="true">✓</span> Approved
                  </span>
                  <h2>{selected.title}</h2>
                  <p>
                    {selected.brandProfile?.name ?? 'Brand'} · Created by{' '}
                    {selected.creator?.name ?? 'Creator'} · Approved{' '}
                    {displayDate(selected.releasePassport?.issuedAt ?? selected.updatedAt)}
                  </p>
                </div>
                {selected.tags?.length > 0 && (
                  <div className="bf-approved-tags">
                    {selected.tags.map((tag) => (
                      <span key={tag}>{tag.replace(/_/g, ' ')}</span>
                    ))}
                  </div>
                )}
              </header>

              <section className="bf-approved-section">
                <h3>Final campaign</h3>
                <pre className="bf-approved-copy">{selected.contentText}</pre>
                {selected.imageUrl && (
                  <figure className="bf-approved-image">
                    <img
                      src={selected.imageUrl}
                      alt={
                        selected.imageAltText?.trim() || selected.imageName || `Image for ${selected.title}`
                      }
                      loading="lazy"
                    />
                    <figcaption>
                      {selected.imageName || 'Campaign image'}
                      {selected.imageAltText
                        ? ` · Alt text: ${selected.imageAltText}`
                        : ' · No alt text supplied'}
                    </figcaption>
                  </figure>
                )}
                {selected.imageAuditData && (
                  <div className="bf-approved-audit-summary">
                    <strong>Saved image audit</strong>
                    <span>Image issues at approval · {imageIssues(selected.imageAuditData).length}</span>
                    {selected.imageAuditData.logoVerification?.outcome && (
                      <span>Logo: {selected.imageAuditData.logoVerification.outcome.replace(/_/g, ' ')}</span>
                    )}
                  </div>
                )}
              </section>

              <ReleasePassportCard passport={selected.releasePassport} />
              <section className="bf-approved-discussion" aria-labelledby="bf-approved-discussion-title">
                <div className="bf-approved-discussion-head">
                  <div>
                    <h3 id="bf-approved-discussion-title">Campaign discussion</h3>
                    <p>Everyone on the team can see these comments.</p>
                  </div>
                  <span>{selected.comments.length}</span>
                </div>
                <div className="bf-approved-thread" aria-live="polite">
                  {selected.comments.length === 0 ? (
                    <div className="bf-approved-thread-empty">
                      <strong>Start the conversation</strong>
                      <p>No comments on this approved campaign yet.</p>
                    </div>
                  ) : (
                    selected.comments.map((comment) => (
                      <article className="bf-approved-comment" key={comment.id}>
                        <div className="bf-approved-comment-meta">
                          <strong>{comment.author?.name ?? 'Workspace member'}</strong>
                          <span>{comment.author?.role ?? 'User'}</span>
                          <time dateTime={comment.createdAt}>
                            {new Date(comment.createdAt).toLocaleString()}
                          </time>
                        </div>
                        {comment.body.startsWith('CREATOR UPDATE') ? (
                          <>
                            <span className="bf-creator-update-badge">Creator submission note</span>
                            <p>{comment.body.split('\n').slice(1).join('\n').trim()}</p>
                          </>
                        ) : comment.body.startsWith('OVERRIDE DECISION') ? (
                          <>
                            <span
                              className={`bf-override-decision-badge ${comment.body.includes('\nDecision: ACCEPTED\n') ? 'accepted' : 'rejected'}`}
                            >
                              {comment.body.includes('\nDecision: ACCEPTED\n')
                                ? 'Override request accepted'
                                : 'Override request rejected'}
                            </span>
                            <p>
                              {comment.body
                                .split('\n')
                                .find((line) => line.startsWith('Decision note: '))
                                ?.slice('Decision note: '.length)}
                            </p>
                          </>
                        ) : (
                          <p>{comment.body}</p>
                        )}
                      </article>
                    ))
                  )}
                </div>
                <form className="bf-approved-comment-form" onSubmit={(event) => void postComment(event)}>
                  <label htmlFor="bf-approved-comment-input">Add to discussion</label>
                  <textarea
                    id="bf-approved-comment-input"
                    rows={3}
                    maxLength={2000}
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    placeholder="Write a comment for everyone viewing this campaign…"
                    disabled={posting}
                  />
                  <div>
                    <span>Visible to all workspace roles</span>
                    <button
                      type="submit"
                      className="bf-btn-primary"
                      disabled={posting || !commentText.trim()}
                    >
                      {posting ? 'Posting…' : 'Post comment'}
                    </button>
                  </div>
                </form>
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
