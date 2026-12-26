import { request } from './lib/api'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  DRAFT_TAG_OPTIONS,
  type DraftTag,
  type SubmissionDetail,
  type SubmissionSummary,
} from './types/campaign'

interface Props {
  token: string
  onOpenDraft: (id: string) => void
  onNewDraft: () => void
}

function tagLabel(value: string) {
  return DRAFT_TAG_OPTIONS.find((tag) => tag.value === value)?.label ?? value
}

function statusLabel(status: string) {
  return status.replace(/_/g, ' ')
}

export default function SavedSubmissionsPanel({ token, onOpenDraft, onNewDraft }: Props) {
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [submittingId, setSubmittingId] = useState<string | null>(null)
  const [savingDetailsId, setSavingDetailsId] = useState<string | null>(null)
  const [editingDetailsId, setEditingDetailsId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editTags, setEditTags] = useState<DraftTag[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [tagFilter, setTagFilter] = useState('ALL')
  const [cardsPerRow, setCardsPerRow] = useState<2 | 3 | 4>(3)
  const [notice, setNotice] = useState<string | null>(null)
  const [pendingSubmit, setPendingSubmit] = useState<SubmissionSummary | null>(null)
  const [submitSummary, setSubmitSummary] = useState('')
  const [submitDialogError, setSubmitDialogError] = useState<string | null>(null)
  const [discussion, setDiscussion] = useState<SubmissionDetail | null>(null)
  const [discussionLoadingId, setDiscussionLoadingId] = useState<string | null>(null)
  const [discussionText, setDiscussionText] = useState('')
  const [discussionBusy, setDiscussionBusy] = useState(false)
  const [discussionNotice, setDiscussionNotice] = useState<string | null>(null)

  const loadSubmissions = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const data = await request<{
        submissions?: SubmissionSummary[]
        error?: string
      }>(`/api/submissions`, {}, token)

      if (!Array.isArray(data?.submissions)) {
        throw new Error(data?.error ?? `Unable to load submissions.`)
      }

      setSubmissions(data.submissions)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved campaigns.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timerId = window.setTimeout(() => void loadSubmissions(), 0)
    return () => window.clearTimeout(timerId)
  }, [loadSubmissions])

  useEffect(() => {
    if (!pendingSubmit && !discussion) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || discussionBusy || submittingId) return
      setPendingSubmit(null)
      setDiscussion(null)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [pendingSubmit, discussion, discussionBusy, submittingId])

  const handleViewDiscussion = async (item: SubmissionSummary) => {
    setDiscussionLoadingId(item.id)
    setError(null)
    setNotice(null)
    setDiscussionNotice(null)

    try {
      // Always fetch the current thread. The campaign may have received comments
      // after the creator last opened My campaigns.
      const data = await request<{
        submission?: SubmissionDetail
        error?: string
      }>(`/api/submissions/${encodeURIComponent(item.id)}`, {}, token)

      if (!data?.submission) {
        throw new Error(data?.error ?? `Unable to load campaign discussion.`)
      }

      setDiscussion(data.submission)
      setDiscussionText('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load campaign discussion.')
    } finally {
      setDiscussionLoadingId(null)
    }
  }

  const handleRefreshDiscussion = async () => {
    if (!discussion || discussionLoadingId) return
    setDiscussionLoadingId(discussion.id)
    setDiscussionNotice(null)
    setError(null)

    try {
      const data = await request<{
        submission?: SubmissionDetail
        error?: string
      }>(`/api/submissions/${encodeURIComponent(discussion.id)}`, {}, token)

      if (!data?.submission) {
        throw new Error(data?.error ?? `Unable to refresh discussion.`)
      }
      setDiscussion(data.submission)
      setDiscussionNotice('Discussion refreshed.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh discussion.')
    } finally {
      setDiscussionLoadingId(null)
    }
  }

  const handlePostDiscussionComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!discussion || !discussionText.trim() || discussionBusy) return

    setDiscussionBusy(true)
    setDiscussionNotice(null)
    setError(null)

    try {
      const data = await request<{
        comment?: SubmissionDetail['comments'][number]
        error?: string
      }>(
        `/api/submissions/${encodeURIComponent(discussion.id)}/comments`,
        {
          method: 'POST',

          body: JSON.stringify({ body: discussionText.trim() }),
        },
        token,
      )

      if (!data?.comment) {
        throw new Error(data?.error ?? `Unable to post comment.`)
      }

      setDiscussion((current) =>
        current && current.id === discussion.id
          ? { ...current, comments: [...current.comments, data.comment!] }
          : current,
      )
      setSubmissions((current) =>
        current.map((item) =>
          item.id === discussion.id
            ? { ...item, _count: { ...item._count, comments: item._count.comments + 1 } }
            : item,
        ),
      )
      setDiscussionText('')
      setDiscussionNotice('Comment posted. It is now part of this campaign’s discussion.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post comment.')
    } finally {
      setDiscussionBusy(false)
    }
  }

  const handleSubmitForReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!pendingSubmit || submittingId) return

    const summary = submitSummary.trim()
    if (summary.length < 10 || summary.length > 1000) {
      setSubmitDialogError('Enter a note for the review team between 10 and 1,000 characters.')
      return
    }

    const item = pendingSubmit
    setSubmittingId(item.id)
    setSubmitDialogError(null)
    setError(null)
    setNotice(null)

    try {
      const data = await request<{
        submission?: { id: string; status: string }
        error?: string
      }>(
        `/api/submissions/${encodeURIComponent(item.id)}/submit`,
        {
          method: 'POST',

          body: JSON.stringify({ changeSummary: summary, expectedUpdatedAt: item.updatedAt }),
        },
        token,
      )

      if (!data?.submission) {
        throw new Error(data?.error ?? `Submission failed.`)
      }

      setPendingSubmit(null)
      setSubmitSummary('')
      setNotice(`“${item.title}” was submitted for review.`)
      await loadSubmissions()
    } catch (err) {
      setSubmitDialogError(err instanceof Error ? err.message : 'Unable to submit for review.')
    } finally {
      setSubmittingId(null)
    }
  }

  const startEditDetails = (item: SubmissionSummary) => {
    setEditingDetailsId(item.id)
    setEditTitle(item.title)
    setEditTags(
      (item.tags ?? []).filter((tag): tag is DraftTag =>
        DRAFT_TAG_OPTIONS.some((option) => option.value === tag),
      ),
    )
    setError(null)
    setNotice(null)
  }

  const toggleEditTag = (tag: DraftTag) => {
    setEditTags((current) =>
      current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag],
    )
  }

  const saveDetails = async (item: SubmissionSummary) => {
    const title = editTitle.trim()
    if (!title) {
      setError('Give this campaign a name before saving.')
      return
    }
    if (title.length > 160) {
      setError('Campaign names must be 160 characters or fewer.')
      return
    }

    setSavingDetailsId(item.id)
    setError(null)
    setNotice(null)

    try {
      const data = await request<{
        submission?: { id: string; title: string; tags?: string[]; updatedAt: string }
        error?: string
      }>(
        `/api/submissions/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',

          body: JSON.stringify({ title, tags: editTags, expectedUpdatedAt: item.updatedAt }),
        },
        token,
      )

      if (!data?.submission) {
        throw new Error(data?.error ?? `Could not save campaign details.`)
      }

      setSubmissions((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                title: data.submission!.title,
                tags: data.submission!.tags ?? editTags,
                updatedAt: data.submission!.updatedAt,
              }
            : entry,
        ),
      )
      setEditingDetailsId(null)
      setNotice('Campaign name and tags saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save campaign details.')
    } finally {
      setSavingDetailsId(null)
    }
  }

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('ALL')
    setTagFilter('ALL')
  }

  const normalizedSearch = search.trim().toLowerCase()
  const filteredSubmissions = submissions.filter((item) => {
    const matchesSearch =
      !normalizedSearch ||
      [item.title, item.brandProfile?.name ?? '', ...(item.tags ?? []).map(tagLabel)].some((value) =>
        value.toLowerCase().includes(normalizedSearch),
      )
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter
    const matchesTag = tagFilter === 'ALL' || (item.tags ?? []).includes(tagFilter)
    return matchesSearch && matchesStatus && matchesTag
  })

  return (
    <section className="bf-saved-page">
      <div className="bf-saved-page-header">
        <div>
          <h1 className="bf-page-title">My campaigns</h1>
          <p className="bf-page-subtitle">
            Find drafts, organize them by type, and track what is waiting for review.
          </p>
        </div>
        <div className="bf-saved-header-actions">
          <div className="bf-saved-card-density" role="group" aria-label="Campaign cards per row">
            <span>Cards per row</span>
            {[2, 3, 4].map((count) => (
              <button
                type="button"
                key={count}
                className={cardsPerRow === count ? 'active' : ''}
                aria-pressed={cardsPerRow === count}
                onClick={() => setCardsPerRow(count as 2 | 3 | 4)}
              >
                {count}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="bf-btn-secondary"
            onClick={() => void loadSubmissions()}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="bf-btn-primary" onClick={onNewDraft}>
            New draft
          </button>
        </div>
      </div>

      {error && (
        <div className="bf-save-feedback error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="bf-save-feedback success" role="status">
          {notice}
        </div>
      )}

      {loading ? (
        <div
          className={`bf-saved-grid bf-saved-grid-columns-${cardsPerRow} bf-saved-grid-loading`}
          role="status"
          aria-live="polite"
          aria-label="Loading saved campaigns"
        >
          {Array.from({ length: cardsPerRow }, (_, index) => (
            <div className="bf-saved-skeleton-card" key={index} aria-hidden="true">
              <span className="bf-skeleton-line short" />
              <span className="bf-skeleton-line" />
              <span className="bf-skeleton-line medium" />
              <span className="bf-skeleton-block" />
            </div>
          ))}
        </div>
      ) : submissions.length === 0 ? (
        <div className="bf-saved-empty surface">
          <div className="vista" /> <h2>No campaigns yet</h2>
          <p>Save a campaign from the studio to find it here.</p>
          <button type="button" className="bf-btn-primary" onClick={onNewDraft}>
            Create your first draft
          </button>
        </div>
      ) : (
        <>
          <div className="bf-saved-filters" aria-label="Filter campaigns">
            <label className="bf-saved-search">
              <span>Search</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Campaign name, brand, or tag"
              />
            </label>
            <label>
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="ALL">All statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="CHANGES_REQUESTED">Changes requested</option>
                <option value="IN_REVIEW">In review</option>
                <option value="APPROVED">Approved</option>
              </select>
            </label>
            <label>
              <span>Campaign type</span>
              <select value={tagFilter} onChange={(event) => setTagFilter(event.target.value)}>
                <option value="ALL">All types</option>
                {DRAFT_TAG_OPTIONS.map((tag) => (
                  <option value={tag.value} key={tag.value}>
                    {tag.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="bf-saved-filter-summary">
              <span>
                {filteredSubmissions.length} of {submissions.length}
              </span>
              {(search || statusFilter !== 'ALL' || tagFilter !== 'ALL') && (
                <button type="button" className="bf-saved-link-button" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="bf-saved-empty">
              <h2>No campaigns match</h2>
              <p>Try another search or clear the filters.</p>
              <button type="button" className="bf-btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <div className={`bf-saved-grid bf-saved-grid-columns-${cardsPerRow}`}>
              {filteredSubmissions.map((item) => {
                const editable = item.status === 'DRAFT' || item.status === 'CHANGES_REQUESTED'
                const isEditing = editingDetailsId === item.id
                const busy = submittingId === item.id || savingDetailsId === item.id

                return (
                  <article className="bf-saved-card" key={item.id}>
                    <div className="bf-saved-card-top">
                      <span className={`bf-saved-status ${item.status.toLowerCase().replace(/_/g, '-')}`}>
                        {statusLabel(item.status)}
                      </span>
                      <span className="bf-saved-brand">{item.brandProfile?.name ?? 'BrandFlight'}</span>
                    </div>

                    {item.imageUrl && (
                      <figure className="bf-saved-image-preview">
                        <img
                          src={item.imageUrl}
                          alt={
                            item.imageAltText?.trim() || item.imageName || `Campaign image for ${item.title}`
                          }
                          loading="lazy"
                        />
                        <figcaption>{item.imageName || 'Campaign image'}</figcaption>
                      </figure>
                    )}

                    <h2 className="bf-saved-title">{item.title}</h2>
                    <div className="bf-saved-tags" aria-label="Campaign tags">
                      {(item.tags ?? []).length > 0 ? (
                        (item.tags ?? []).map((tag) => (
                          <span className="bf-saved-tag" key={tag}>
                            {tagLabel(tag)}
                          </span>
                        ))
                      ) : (
                        <span className="bf-saved-no-tags">No type tags</span>
                      )}
                    </div>
                    <p className="bf-saved-meta">Updated {new Date(item.updatedAt).toLocaleString()}</p>
                    <div className="bf-saved-counts">
                      <span>{item._count.findings} findings</span>
                      <button
                        type="button"
                        className="bf-saved-discussion-link"
                        disabled={busy || discussionLoadingId !== null}
                        onClick={() => void handleViewDiscussion(item)}
                      >
                        {discussionLoadingId === item.id
                          ? 'Loading discussion…'
                          : `View discussion (${item._count.comments})`}
                      </button>
                      <span>
                        {item._count.revisions} {item._count.revisions === 1 ? 'revision' : 'revisions'}
                      </span>
                    </div>

                    {editable && !isEditing && (
                      <button
                        type="button"
                        className="bf-saved-link-button bf-saved-edit-link"
                        disabled={busy}
                        onClick={() => startEditDetails(item)}
                      >
                        Edit name &amp; tags
                      </button>
                    )}

                    {editable && isEditing && (
                      <form
                        className="bf-saved-edit-form"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void saveDetails(item)
                        }}
                      >
                        <label>
                          <span>Campaign name</span>
                          <input
                            value={editTitle}
                            maxLength={160}
                            onChange={(event) => setEditTitle(event.target.value)}
                            required
                            disabled={savingDetailsId === item.id}
                          />
                        </label>
                        <fieldset>
                          <legend>Campaign type tags</legend>
                          <div className="bf-saved-tag-options">
                            {DRAFT_TAG_OPTIONS.map((tag) => (
                              <label key={tag.value}>
                                <input
                                  type="checkbox"
                                  checked={editTags.includes(tag.value)}
                                  onChange={() => toggleEditTag(tag.value)}
                                  disabled={savingDetailsId === item.id}
                                />
                                <span>{tag.label}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <div className="bf-saved-edit-actions">
                          <button
                            type="submit"
                            className="bf-btn-primary"
                            disabled={savingDetailsId === item.id}
                          >
                            {savingDetailsId === item.id ? 'Saving…' : 'Save details'}
                          </button>
                          <button
                            type="button"
                            className="bf-btn-secondary"
                            disabled={savingDetailsId === item.id}
                            onClick={() => setEditingDetailsId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="bf-saved-card-footer">
                      {editable ? (
                        <div className="bf-saved-card-actions">
                          <button
                            type="button"
                            className="bf-btn-secondary"
                            disabled={busy || isEditing}
                            onClick={() => onOpenDraft(item.id)}
                          >
                            Open draft
                          </button>
                          <button
                            type="button"
                            className="bf-btn-primary"
                            disabled={busy || isEditing}
                            onClick={() => {
                              setPendingSubmit(item)
                              setSubmitSummary('')
                              setSubmitDialogError(null)
                            }}
                          >
                            Submit for review
                          </button>
                        </div>
                      ) : (
                        <span className="bf-saved-readonly">
                          {item.status === 'IN_REVIEW'
                            ? 'Awaiting reviewer decision'
                            : item.status === 'APPROVED'
                              ? 'Approved'
                              : 'Editing unavailable in this view'}
                        </span>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
      {pendingSubmit && (
        <div
          className="bf-submit-review-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && submittingId !== pendingSubmit.id) {
              setPendingSubmit(null)
              setSubmitSummary('')
              setSubmitDialogError(null)
            }
          }}
        >
          <section
            className="bf-submit-review-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bf-submit-review-title"
            aria-describedby="bf-submit-review-description"
          >
            <span className="bf-submit-review-eyebrow">REVIEW SUBMISSION</span>
            <h2 id="bf-submit-review-title">What should the review team know?</h2>
            <p id="bf-submit-review-description">
              Share the campaign context, goals, or key updates for the review team. This note will be saved
              to campaign activity, whether this is the first submission or a revised draft.
            </p>
            <div className="bf-submit-review-campaign">
              <span>Campaign</span>
              <strong>{pendingSubmit.title}</strong>
            </div>
            <form className="bf-submit-review-form" onSubmit={(event) => void handleSubmitForReview(event)}>
              <label htmlFor="bf-submit-review-summary">Note for the review team</label>
              <textarea
                id="bf-submit-review-summary"
                rows={5}
                minLength={10}
                maxLength={1000}
                required
                value={submitSummary}
                onChange={(event) => {
                  setSubmitSummary(event.target.value)
                  setSubmitDialogError(null)
                }}
                placeholder="For example: This is the first review of our product launch campaign for existing customers. The draft is ready for feedback on tone and claims."
                disabled={submittingId === pendingSubmit.id}
                autoFocus
              />
              <div className="bf-submit-review-counter-row">
                <span>10 characters minimum · 1,000 maximum</span>
                <output
                  className={
                    submitSummary.trim().length >= 10 && submitSummary.length <= 1000
                      ? 'is-valid'
                      : 'is-invalid'
                  }
                >
                  {submitSummary.length.toLocaleString()} / 1,000
                </output>
              </div>
              {submitDialogError && (
                <p className="bf-submit-review-error" role="alert">
                  {submitDialogError}
                </p>
              )}
              <div className="bf-submit-review-actions">
                <button
                  type="button"
                  className="bf-btn-secondary"
                  disabled={submittingId === pendingSubmit.id}
                  onClick={() => {
                    setPendingSubmit(null)
                    setSubmitSummary('')
                    setSubmitDialogError(null)
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bf-btn-primary"
                  disabled={
                    submittingId === pendingSubmit.id ||
                    submitSummary.trim().length < 10 ||
                    submitSummary.length > 1000
                  }
                >
                  {submittingId === pendingSubmit.id ? 'Submitting…' : 'Send to review'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {discussion && (
        <div className="bf-discussion-backdrop">
          <section
            className="bf-discussion-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bf-discussion-title"
          >
            <header className="bf-discussion-header">
              <div>
                <span className="bf-discussion-eyebrow">CAMPAIGN DISCUSSION</span>
                <h2 id="bf-discussion-title">{discussion.title}</h2>
                <p>
                  {statusLabel(discussion.status)} · {discussion.comments.length} comments
                </p>
              </div>
              <div className="bf-discussion-header-actions">
                <button
                  type="button"
                  className="bf-btn-secondary"
                  disabled={discussionLoadingId !== null || discussionBusy}
                  onClick={() => void handleRefreshDiscussion()}
                >
                  {discussionLoadingId === discussion.id ? 'Refreshing…' : 'Refresh comments'}
                </button>
                <button
                  type="button"
                  className="bf-btn-secondary"
                  onClick={() => {
                    setDiscussion(null)
                    setDiscussionText('')
                    setDiscussionNotice(null)
                  }}
                >
                  Close
                </button>
              </div>
            </header>

            {error && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}
            {discussionNotice && (
              <div className="bf-save-feedback success" role="status">
                {discussionNotice}
              </div>
            )}
            <div className="bf-discussion-thread" aria-live="polite">
              {discussion.comments.length === 0 ? (
                <div className="bf-discussion-empty">
                  <strong>No comments yet</strong>
                  <p>
                    Reviewer and manager comments will appear here as soon as they are posted. You can also
                    leave a comment for the review team.
                  </p>
                </div>
              ) : (
                discussion.comments.map((comment) => (
                  <article
                    className={`bf-discussion-comment${comment.body.startsWith('OVERRIDE REQUEST') ? ' bf-discussion-comment-override' : ''}${comment.body.startsWith('CHANGE REQUEST') ? ' bf-discussion-comment-request' : ''}${comment.body.startsWith('CREATOR UPDATE') ? ' bf-discussion-comment-update' : ''}`}
                    key={comment.id}
                  >
                    <div className="bf-discussion-comment-meta">
                      <strong>{comment.author?.name ?? 'Workspace member'}</strong>
                      <span>{comment.author?.role ?? 'User'}</span>
                      <time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString()}</time>
                    </div>
                    {comment.body.startsWith('CREATOR UPDATE') ? (
                      <>
                        <span className="bf-creator-update-badge">Creator submission note</span>
                        <div className="bf-creator-update-content">
                          <p>{comment.body.split('\n').slice(1).join('\n').trim()}</p>
                        </div>
                      </>
                    ) : comment.body.startsWith('CHANGE REQUEST') ? (
                      <>
                        <span className="bf-change-request-badge">Changes requested · action required</span>
                        <div className="bf-change-request-content">
                          <p>{comment.body.split('\n').slice(1).join('\n').trim()}</p>
                        </div>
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
                    ) : comment.body.startsWith('OVERRIDE REQUEST') ? (
                      <>
                        <span className="bf-override-message-badge">Creator override request</span>
                        <div className="bf-override-message-content">
                          {comment.body
                            .split('\n')
                            .slice(1)
                            .filter(Boolean)
                            .map((line, index) => {
                              const separator = line.indexOf(':')
                              return (
                                <p key={`${comment.id}-detail-${index}`}>
                                  {separator > 0 ? (
                                    <>
                                      <strong>{line.slice(0, separator + 1)}</strong>{' '}
                                      {line.slice(separator + 1).trim()}
                                    </>
                                  ) : (
                                    line
                                  )}
                                </p>
                              )
                            })}
                        </div>
                      </>
                    ) : (
                      <p>{comment.body}</p>
                    )}
                  </article>
                ))
              )}
            </div>

            <form
              className="bf-discussion-form"
              onSubmit={(event) => void handlePostDiscussionComment(event)}
            >
              <label htmlFor="bf-creator-discussion-input">Add a comment</label>
              <textarea
                id="bf-creator-discussion-input"
                rows={3}
                maxLength={2000}
                value={discussionText}
                onChange={(event) => setDiscussionText(event.target.value)}
                placeholder="Ask a question or reply to the review team…"
                disabled={discussionBusy}
              />
              <div className="bf-discussion-form-footer">
                <p>Comments stay attached to this campaign, regardless of its review status.</p>
                <button
                  type="submit"
                  className="bf-btn-primary"
                  disabled={discussionBusy || !discussionText.trim()}
                >
                  {discussionBusy ? 'Posting…' : 'Post comment'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
