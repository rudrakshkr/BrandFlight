import type { ImageAuditData } from './imageAudit'
export interface SubmissionSummary {
  id: string
  title: string
  status: string
  createdAt: string
  updatedAt: string
  brandProfile: { id: string; name: string }
  _count: { findings: number; comments: number; revisions: number }
  imageUrl?: string | null
  imageName?: string | null
  imageAltText?: string | null
  tags?: string[]
}

export interface SubmissionDetail {
  id: string
  title: string
  contentText: string
  status: string
  brandProfileId: string
  brandProfile: { id: string; name: string }
  imageName: string | null
  imageAltText: string | null
  imageAuditData: ImageAuditData | null
  findings: Array<{
    category: 'TONE' | 'TERMINOLOGY' | 'CLAIM' | 'VISUAL' | 'ACCESSIBILITY'
    severity: 'INFO' | 'WARNING' | 'ERROR'
    title: string
    message: string
    evidence: string | null
    suggestion: string | null
    originalSpan: string | null
    suggestedSpan: string | null
    ruleCode: string | null
    confidence: string | null
  }>
  imageUrl: string | null
  imagePublicId: string | null
  textAuditReceiptId?: string | null
  imageAuditReceiptId?: string | null
  tags?: string[]
  comments: Array<{
    id: string
    body: string
    overrideReasonCategory?: 'RULE_UNCLEAR' | 'CHANNEL_EXCEPTION' | 'FALSE_POSITIVE' | null
    createdAt: string
    author?: { id: string; name: string; email: string; role: string }
  }>
}

export const DRAFT_TAG_OPTIONS = [
  { value: 'SOCIAL', label: 'Social' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'BLOG', label: 'Blog' },
  { value: 'LANDING_PAGE', label: 'Landing page' },
  { value: 'PAID_AD', label: 'Paid ad' },
  { value: 'PRODUCT', label: 'Product' },
  { value: 'OTHER', label: 'Other' },
] as const

export type DraftTag = (typeof DRAFT_TAG_OPTIONS)[number]['value']
