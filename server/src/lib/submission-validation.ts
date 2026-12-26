import type { Prisma } from "../../generated/prisma/client.js";
import { auditConfigHash, imageAuditInputHash, sha256Text } from "./audit-receipts.js";
import { canonicalJson } from "./release-passport.js";
import { prisma } from "./prisma.js";
const CATEGORIES = ["TONE", "TERMINOLOGY", "CLAIM", "VISUAL", "ACCESSIBILITY"] as const;

const SEVERITIES = ["INFO", "WARNING", "ERROR"] as const;

export type PersistedFinding = {
  category: (typeof CATEGORIES)[number];
  severity: (typeof SEVERITIES)[number];
  title: string;
  message: string;
  evidence: string | null;
  suggestion: string | null;
  originalSpan: string | null;
  suggestedSpan: string | null;
  ruleCode: string | null;
  confidence: string | null;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function getRouteParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function parseFindings(value: unknown): PersistedFinding[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) return null;

  const findings: PersistedFinding[] = [];

  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.category !== "string" ||
      !CATEGORIES.includes(item.category as (typeof CATEGORIES)[number]) ||
      typeof item.severity !== "string" ||
      !SEVERITIES.includes(item.severity as (typeof SEVERITIES)[number]) ||
      !nonEmptyString(item.title) ||
      !nonEmptyString(item.message)
    ) {
      return null;
    }

    const optionalText = (field: string) => {
      const entry = item[field];
      return typeof entry === "string" && entry.trim() ? entry.trim() : null;
    };

    findings.push({
      category: item.category as PersistedFinding["category"],
      severity: item.severity as PersistedFinding["severity"],
      title: item.title.trim(),
      message: item.message.trim(),
      evidence: optionalText("evidence"),
      suggestion: optionalText("suggestion"),
      originalSpan: optionalText("originalSpan"),
      suggestedSpan: optionalText("suggestedSpan"),
      ruleCode: optionalText("ruleCode"),
      confidence: optionalText("confidence"),
    });
  }

  return findings;
}

const SUBMISSION_TAGS = ["SOCIAL", "EMAIL", "BLOG", "LANDING_PAGE", "PAID_AD", "PRODUCT", "OTHER"] as const;
type SubmissionTag = (typeof SUBMISSION_TAGS)[number];

export function parseSubmissionTags(value: unknown): SubmissionTag[] | null {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > SUBMISSION_TAGS.length ||
    !value.every((tag) => typeof tag === "string" && SUBMISSION_TAGS.includes(tag as SubmissionTag))
  ) {
    return null;
  }
  return [...new Set(value as SubmissionTag[])];
}

type ImageAuditParseResult = {
  valid: boolean;
  present: boolean;
  value?: Prisma.InputJsonValue | null;
};

export function parseImageAuditData(value: unknown): ImageAuditParseResult {
  if (value === undefined) return { valid: true, present: false };
  if (value === null) {
    return { valid: true, present: true, value: null };
  }

  if (
    !isRecord(value) ||
    !isRecord(value.image) ||
    !Array.isArray(value.findings) ||
    value.findings.length > 24 ||
    !Number.isInteger(value.totalFindings) ||
    value.totalFindings !== value.findings.length
  ) {
    return { valid: false, present: true };
  }

  const image = value.image;
  const validDimension = (item: unknown) =>
    item === null || (typeof item === "number" && Number.isFinite(item) && item > 0);
  const validColors = (item: unknown) =>
    Array.isArray(item) &&
    item.length <= 20 &&
    item.every((color) => typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color));

  if (
    !nonEmptyString(image.name) ||
    image.name.length > 255 ||
    !nonEmptyString(image.format) ||
    image.format.length > 20 ||
    !validDimension(image.width) ||
    !validDimension(image.height) ||
    !validColors(image.dominantColors) ||
    !validColors(image.approvedColors) ||
    !Number.isInteger(image.altTextLength) ||
    (image.altTextLength as number) < 0 ||
    (image.altTextLength as number) > 1000
  ) {
    return { valid: false, present: true };
  }

  for (const item of value.findings) {
    if (
      !isRecord(item) ||
      (item.category !== "VISUAL" && item.category !== "ACCESSIBILITY") ||
      (item.severity !== "WARNING" && item.severity !== "ERROR") ||
      !nonEmptyString(item.title) ||
      !nonEmptyString(item.message)
    ) {
      return { valid: false, present: true };
    }
  }

  const serialized = JSON.stringify(value);
  if (serialized.length > 100_000) {
    return { valid: false, present: true };
  }

  return {
    valid: true,
    present: true,
    value: value as Prisma.InputJsonValue,
  };
}

type CloudinaryAsset = {
  present: boolean;
  valid: boolean;
  imageUrl: string | null;
  publicId: string | null;
};

export function parseCloudinaryAsset(
  imageUrl: unknown,
  publicId: unknown,
  present: boolean,
): CloudinaryAsset {
  if (!present) {
    return { present: false, valid: true, imageUrl: null, publicId: null };
  }

  if (imageUrl === null && publicId === null) {
    return { present: true, valid: true, imageUrl: null, publicId: null };
  }

  const validUrl =
    typeof imageUrl === "string" &&
    /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/.+$/.test(imageUrl);

  const validPublicId =
    typeof publicId === "string" &&
    publicId.length > 0 &&
    publicId.length <= 512 &&
    /^[A-Za-z0-9_./-]+$/.test(publicId);

  if (!validUrl || !validPublicId) {
    return { present: true, valid: false, imageUrl: null, publicId: null };
  }

  return {
    present: true,
    valid: true,
    imageUrl: imageUrl as string,
    publicId: publicId as string,
  };
}

export async function loadAuditBrand(brandProfileId: string) {
  return prisma.brandProfile.findUnique({
    where: { id: brandProfileId },
    include: {
      rules: { where: { isActive: true } },
      facts: { where: { isActive: true } },
      assets: { where: { assetType: "PRIMARY_LOGO" }, take: 1 },
    },
  });
}

type AuditBrand = NonNullable<Awaited<ReturnType<typeof loadAuditBrand>>>;
type AuditReceiptRecord = {
  id: string;
  kind: string;
  userId: string;
  brandProfileId: string;
  inputHash: string;
  configHash: string;
  result: unknown;
};

function receiptMatches(
  receipt: AuditReceiptRecord | null,
  expected: {
    kind: "TEXT" | "IMAGE";
    userId: string;
    brandProfileId: string;
    inputHash: string;
    configHash: string;
  },
): receipt is AuditReceiptRecord {
  return Boolean(
    receipt &&
    receipt.kind === expected.kind &&
    receipt.userId === expected.userId &&
    receipt.brandProfileId === expected.brandProfileId &&
    receipt.inputHash === expected.inputHash &&
    receipt.configHash === expected.configHash,
  );
}

export async function validateTextAuditReceipt(
  receiptId: unknown,
  userId: string,
  brandProfileId: string,
  contentText: string,
  brand: AuditBrand,
) {
  if (!nonEmptyString(receiptId)) return null;
  const receipt = await prisma.auditReceipt.findUnique({ where: { id: receiptId } });
  if (
    !receiptMatches(receipt, {
      kind: "TEXT",
      userId,
      brandProfileId,
      inputHash: sha256Text(contentText),
      configHash: auditConfigHash(brand, "TEXT"),
    })
  )
    return null;

  if (!isRecord(receipt.result)) return null;
  const findings = parseFindings(receipt.result.findings);
  if (!findings) return null;

  const semanticStatus: "completed" | "unavailable" =
    receipt.result.semanticStatus === "completed" ? "completed" : "unavailable";

  return {
    receiptId: receipt.id,
    findings,
    resultHash: sha256Text(canonicalJson(receipt.result)),
    semanticStatus,
  };
}

export async function validateImageAuditReceipt(
  receiptId: unknown,
  userId: string,
  brandProfileId: string,
  imageUrl: string,
  imagePublicId: string,
  imageAltText: string | null,
  brand: AuditBrand,
) {
  if (!nonEmptyString(receiptId)) return null;
  const receipt = await prisma.auditReceipt.findUnique({ where: { id: receiptId } });
  const inputHash = imageAuditInputHash({ secureUrl: imageUrl, publicId: imagePublicId }, imageAltText ?? "");
  if (
    !receiptMatches(receipt, {
      kind: "IMAGE",
      userId,
      brandProfileId,
      inputHash,
      configHash: auditConfigHash(brand, "IMAGE"),
    })
  )
    return null;

  const parsed = parseImageAuditData(receipt.result);
  if (!parsed.valid || !parsed.present || !parsed.value || !isRecord(receipt.result)) return null;
  const asset = isRecord(receipt.result.asset) ? receipt.result.asset : null;
  const image = isRecord(receipt.result.image) ? receipt.result.image : null;
  if (
    !asset ||
    asset.secureUrl !== imageUrl ||
    asset.publicId !== imagePublicId ||
    !image ||
    !nonEmptyString(image.name)
  )
    return null;

  return {
    receiptId: receipt.id,
    value: parsed.value,
    result: receipt.result,
    resultHash: sha256Text(canonicalJson(receipt.result)),
    imageName: image.name,
  };
}
