import type { SubmissionDetail } from '../types/campaign'
import type { ImageAuditData } from '../types/imageAudit'
export type Detail = SubmissionDetail & { updatedAt: string; semanticStatus?: string }
export type Finding = Detail['findings'][number]
export type CopyAudit = {
  auditReceiptId: string
  findings: Finding[]
  semanticStatus?: string
  privacy?: { totalUniqueValues: number; categories: { type: string; count: number }[] }
}
export interface Artwork {
  file?: File
  asset?: ImageAuditData['asset']
  name: string
  alt: string
  report?: ImageAuditData
  consent: boolean
}
export interface Draft {
  title: string
  content: string
  tags: string[]
  artwork: Artwork
  audit?: CopyAudit
}
export const examples = [
  {
    title: 'Kullu Valley Shawl — Winter launch',
    tags: ['SOCIAL'],
    content:
      'The BEST shawl in the Himalayas. Our Kullu Valley Shawl is 100% cashmere and guarantees warmth for a lifetime. Now only ₹999.',
  },
  {
    title: 'Kinnauri Striped Muffler — Social ad',
    tags: ['PAID_AD'],
    content:
      'The Kinnauri Striped Muffler is made from 100% Angora and now available for ₹699. Get guaranteed all-day warmth with the softest finish in the valley.',
  },
  {
    title: 'Kullu Valley Shawl — Product overview',
    tags: ['PRODUCT'],
    content:
      'Meet the Kullu Valley Shawl, hand-woven on traditional pit looms in Kullu, Himachal Pradesh. Made from pure Himalayan wool that is hand-spun and naturally dyed, it features Kullu buti geometric patterns. Price: ₹2,499.',
  },
]
export const blankImage: Artwork = { name: '', alt: '', consent: false }
export const blank: Draft = { title: '', content: '', tags: [], artwork: blankImage }
export function readDraft(item: Detail): Draft {
  return {
    title: item.title,
    content: item.contentText,
    tags: item.tags ?? [],
    audit: item.textAuditReceiptId
      ? {
          auditReceiptId: item.textAuditReceiptId,
          findings: item.findings.filter((f) => f.category !== 'VISUAL' && f.category !== 'ACCESSIBILITY'),
          semanticStatus: item.semanticStatus,
        }
      : undefined,
    artwork: {
      ...blankImage,
      name: item.imageName ?? '',
      alt: item.imageAltText ?? '',
      asset:
        item.imageUrl && item.imagePublicId
          ? { secureUrl: item.imageUrl, publicId: item.imagePublicId }
          : undefined,
      report:
        item.imageAuditData && item.imageAuditReceiptId
          ? { ...item.imageAuditData, auditReceiptId: item.imageAuditReceiptId }
          : undefined,
    },
  }
}
export function saveBody(draft: Draft, brandProfileId: string, expectedUpdatedAt?: string) {
  const { title, content, tags, audit, artwork } = draft
  return {
    brandProfileId,
    expectedUpdatedAt,
    title: title.trim(),
    contentText: content,
    tags,
    textAuditReceiptId: audit?.auditReceiptId ?? null,
    imageAuditReceiptId: artwork.report?.auditReceiptId ?? null,
    imageUrl: artwork.asset?.secureUrl ?? null,
    imagePublicId: artwork.asset?.publicId ?? null,
    imageName: artwork.asset ? artwork.name : null,
    imageAltText: artwork.asset ? artwork.alt.trim() : null,
  }
}
