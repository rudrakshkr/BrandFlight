import { request } from './lib/api'
import { BookOpen, CheckCheck, ArrowUpRight, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

interface SubmissionSummary {
  id: string
  title: string
  status: 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | string
  createdAt: string
  updatedAt: string
  brandProfile?: { id: string; name: string } | null
  creator?: { id: string; name: string; email: string } | null
  reviewer?: { id: string; name: string; email: string } | null
  _count?: { findings: number; comments: number; revisions: number }
}

type OverrideReasonCategory = 'RULE_UNCLEAR' | 'CHANNEL_EXCEPTION' | 'FALSE_POSITIVE' | 'UNCATEGORIZED'

interface OverrideInsightBucket {
  category: OverrideReasonCategory
  total: number
  pending: number
  accepted: number
  rejected: number
}

interface OverrideRuleInsight {
  ruleCode: string
  total: number
  pending: number
  accepted: number
  rejected: number
}

interface OverrideGovernanceInsights {
  totalRequests: number
  pending: number
  accepted: number
  rejected: number
  categories: OverrideInsightBucket[]
  topRules: OverrideRuleInsight[]
  recurringRuleThreshold: number
}

interface ManagerDashboardProps {
  token: string
  onOpenReviewQueue: () => void
  onOpenRulebook: () => void
  onOpenSubmission: (submissionId: string) => void
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  DRAFT: { label: 'Draft', className: 'draft' },
  IN_REVIEW: { label: 'In review', className: 'review' },
  CHANGES_REQUESTED: { label: 'Changes requested', className: 'changes' },
  APPROVED: { label: 'Approved', className: 'approved' },
}

function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

const OVERRIDE_REASON_LABELS: Record<OverrideReasonCategory, string> = {
  RULE_UNCLEAR: 'Rule unclear',
  CHANNEL_EXCEPTION: 'Channel exception',
  FALSE_POSITIVE: 'Incorrect warning',
  UNCATEGORIZED: 'Other',
}

export default function ManagerDashboard({
  token,
  onOpenReviewQueue,
  onOpenRulebook,
  onOpenSubmission,
}: ManagerDashboardProps) {
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('ALL')
  const [governanceInsights, setGovernanceInsights] = useState<OverrideGovernanceInsights | null>(null)
  const [insightsLoading, setInsightsLoading] = useState(true)
  const [insightsError, setInsightsError] = useState<string | null>(null)

  const loadSubmissions = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const data = await request<{
        submissions?: SubmissionSummary[]
        error?: string
      }>(`/api/submissions`, {}, token)

      if (!data?.submissions) {
        throw new Error(data?.error ?? `Unable to load submissions.`)
      }

      setSubmissions(data.submissions)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the Workspace overview.')
    } finally {
      setLoading(false)
    }
  }, [token])

  const loadGovernanceInsights = useCallback(async () => {
    setInsightsLoading(true)
    setInsightsError(null)

    try {
      const data = await request<{
        insights?: OverrideGovernanceInsights
        error?: string
      }>(`/api/submissions/governance/override-insights`, {}, token)

      if (!data?.insights) {
        throw new Error(data?.error ?? `Unable to load governance insights.`)
      }

      setGovernanceInsights(data.insights)
    } catch (err) {
      setInsightsError(err instanceof Error ? err.message : 'Unable to load governance insights.')
    } finally {
      setInsightsLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSubmissions()
      void loadGovernanceInsights()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadGovernanceInsights, loadSubmissions])

  const counts = useMemo(
    () => ({
      total: submissions.length,
      draft: submissions.filter((item) => item.status === 'DRAFT').length,
      inReview: submissions.filter((item) => item.status === 'IN_REVIEW').length,
      changesRequested: submissions.filter((item) => item.status === 'CHANGES_REQUESTED').length,
      approved: submissions.filter((item) => item.status === 'APPROVED').length,
    }),
    [submissions],
  )

  const filtered = useMemo(() => {
    const rows = filter === 'ALL' ? submissions : submissions.filter((item) => item.status === filter)
    return [...rows].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }, [filter, submissions])

  return (
    <section className="bf-manager-page">
      <header className="bf-manager-hero">
        <div>
          <h1 className="bf-page-title">Workspace overview</h1>
          <p className="bf-page-subtitle">Track campaigns and review requests.</p>
        </div>
        <button
          type="button"
          className="bf-btn-secondary"
          onClick={() => {
            void loadSubmissions()
            void loadGovernanceInsights()
          }}
          disabled={loading || insightsLoading}
        >
          {loading || insightsLoading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      <div className="bf-manager-actions">
        <button type="button" className="bf-manager-action" onClick={onOpenReviewQueue}>
          <span className="bf-manager-action-icon" aria-hidden="true">
            <CheckCheck />
          </span>
          <span>
            <strong>Review queue</strong>
            <small>Review submissions and give feedback.</small>
          </span>
          <span className="bf-manager-action-arrow" aria-hidden="true">
            <ArrowUpRight />
          </span>
        </button>
        <button type="button" className="bf-manager-action" onClick={onOpenRulebook}>
          <span className="bf-manager-action-icon" aria-hidden="true">
            <BookOpen />
          </span>
          <span>
            <strong>Brand rulebook</strong>
            <small>Edit rules, facts and colors.</small>
          </span>
          <span className="bf-manager-action-arrow" aria-hidden="true">
            <ArrowUpRight />
          </span>
        </button>
      </div>

      {error && (
        <div className="bf-save-feedback error" role="alert">
          {error}
        </div>
      )}

      <section className="bf-manager-metrics" aria-label="Submission status overview">
        <article className="bf-manager-metric bf-manager-metric-total">
          <span className="bf-manager-metric-label">Total</span>
          <strong>{loading ? '—' : counts.total}</strong>
        </article>
        <article className="bf-manager-metric">
          <span className="bf-manager-metric-label">In review</span>
          <strong>{loading ? '—' : counts.inReview}</strong>
        </article>
        <article className="bf-manager-metric">
          <span className="bf-manager-metric-label">Needs edits</span>
          <strong>{loading ? '—' : counts.changesRequested}</strong>
        </article>
        <article className="bf-manager-metric">
          <span className="bf-manager-metric-label">Approved</span>
          <strong>{loading ? '—' : counts.approved}</strong>
        </article>
      </section>

      <section className="bf-manager-table-card">
        <div className="bf-manager-table-header">
          <div>
            <h2>Submission register</h2>
            <p>
              {filtered.length} of {submissions.length} campaigns
            </p>
          </div>
          <label className="bf-manager-filter">
            <span className="bf-manager-sr-only">Filter submissions by status</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="ALL">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="IN_REVIEW">In review</option>
              <option value="CHANGES_REQUESTED">Changes requested</option>
              <option value="APPROVED">Approved</option>
            </select>
          </label>
        </div>

        {loading ? (
          <div className="bf-manager-empty">Loading campaigns…</div>
        ) : filtered.length === 0 ? (
          <div className="bf-manager-empty">
            <strong>No submissions in this view</strong>
            <p>Try another status.</p>
          </div>
        ) : (
          <div className="bf-manager-register">
            <table className="bf-manager-table" aria-label="Campaigns">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Creator</th>
                  <th>Status</th>
                  <th>Reviewer</th>
                  <th>Updated</th>
                  <th>Activity</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const meta = STATUS_META[item.status] ?? {
                    label: item.status.replace(/_/g, ' '),
                    className: 'draft',
                  }
                  return (
                    <tr key={item.id}>
                      <td className="register-name">
                        <button
                          type="button"
                          className="bf-manager-row-clickable"
                          onClick={() => onOpenSubmission(item.id)}
                        >
                          <span>{item.title}</span>
                          <ChevronRight size={17} aria-hidden="true" />
                        </button>
                        <small>{item.brandProfile?.name ?? 'BrandFlight'}</small>
                      </td>
                      <td>
                        <span className="register-label">Creator</span>
                        {item.creator?.name ?? 'Unknown'}
                      </td>
                      <td className="register-status">
                        <span className={`bf-manager-status ${meta.className}`}>{meta.label}</span>
                      </td>
                      <td>
                        <span className="register-label">Reviewer</span>
                        {item.reviewer?.name ?? 'Unassigned'}
                      </td>
                      <td className="register-date">
                        <span className="register-label">Updated</span>
                        <time dateTime={item.updatedAt}>{dateLabel(item.updatedAt)}</time>
                      </td>
                      <td className="register-activity">
                        <span>
                          {item._count?.revisions ?? 0}{' '}
                          {item._count?.revisions === 1 ? 'revision' : 'revisions'}
                        </span>
                        <span>
                          {item._count?.comments ?? 0} {item._count?.comments === 1 ? 'comment' : 'comments'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="bf-manager-register-footnote">Select a campaign to see its details.</p>
      </section>

      <section className="bf-governance-insights" aria-labelledby="bf-governance-insights-title">
        <header className="bf-governance-insights-header">
          <div>
            <h2 id="bf-governance-insights-title">Exception requests</h2>
            <p>See why creators asked for exceptions.</p>
          </div>
          <span className="bf-governance-period">All time</span>
        </header>

        {insightsLoading ? (
          <div className="bf-governance-empty" aria-live="polite">
            Loading requests…
          </div>
        ) : insightsError ? (
          <div className="bf-governance-empty bf-governance-error" role="alert">
            {insightsError}
          </div>
        ) : governanceInsights && governanceInsights.totalRequests === 0 ? (
          <div className="bf-governance-empty">
            <strong>No requests yet</strong>
          </div>
        ) : governanceInsights ? (
          <>
            <div className="bf-governance-metrics" aria-label="Override decision summary">
              <article>
                <span>Total requests</span>
                <strong>{governanceInsights.totalRequests}</strong>
              </article>
              <article>
                <span>Pending</span>
                <strong>{governanceInsights.pending}</strong>
              </article>
              <article>
                <span>Accepted</span>
                <strong>{governanceInsights.accepted}</strong>
              </article>
              <article>
                <span>Rejected</span>
                <strong>{governanceInsights.rejected}</strong>
              </article>
            </div>

            <div className="bf-governance-breakdowns">
              <section className="bf-governance-breakdown">
                <div className="bf-governance-breakdown-heading">
                  <h3>Reasons</h3>
                </div>
                <div className="bf-governance-reason-list">
                  {governanceInsights.categories.map((item) => (
                    <article key={item.category} className="bf-governance-reason">
                      <div className="bf-governance-reason-topline">
                        <strong>{OVERRIDE_REASON_LABELS[item.category]}</strong>
                        <span>{item.total}</span>
                      </div>
                      <div className="bf-governance-reason-meta">
                        <span>{item.pending} pending</span>
                        <span>{item.accepted} accepted</span>
                        <span>{item.rejected} rejected</span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <section className="bf-governance-breakdown">
                <div className="bf-governance-breakdown-heading">
                  <h3>Most cited rules</h3>
                </div>
                {governanceInsights.topRules.length === 0 ? (
                  <div className="bf-governance-no-rules">No rules were cited.</div>
                ) : (
                  <div className="bf-governance-rule-list">
                    {governanceInsights.topRules.map((item) => (
                      <article key={item.ruleCode} className="bf-governance-rule">
                        <div className="bf-governance-rule-topline">
                          <code>{item.ruleCode}</code>
                          <strong>
                            {item.total} {item.total === 1 ? 'request' : 'requests'}
                          </strong>
                        </div>
                        <div className="bf-governance-rule-track" aria-hidden="true">
                          <span
                            style={{
                              width: `${Math.max(4, (item.total / governanceInsights.topRules[0]!.total) * 100)}%`,
                            }}
                          />
                        </div>
                        <div className="bf-governance-rule-footer">
                          <span>
                            {item.pending} pending · {item.accepted} accepted · {item.rejected} rejected
                          </span>
                          <span
                            className={
                              item.total >= governanceInsights.recurringRuleThreshold
                                ? 'is-recurring'
                                : 'is-early'
                            }
                          >
                            {item.total >= governanceInsights.recurringRuleThreshold
                              ? 'Frequent'
                              : 'Occasional'}
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <p className="bf-governance-footnote">
              Frequent rules appear in at least {governanceInsights.recurringRuleThreshold} requests.
              Accepting a request still requires a separate campaign review.
            </p>
          </>
        ) : null}
      </section>
    </section>
  )
}
