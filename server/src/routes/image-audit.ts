import { extractDominantColors } from "../lib/dominant-colors.js";
import { contrastFindings, type ImageFinding } from "../lib/image-findings.js";
import { Router, type Request, type Response } from "express";
import { uploadImage, downloadCloudinaryImage, MAX_IMAGE_BYTES } from "../lib/image-storage.js";
import multer from "multer";
import sharp from "sharp";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { auditConfigHash, createAuditReceiptId, imageAuditInputHash } from "../lib/audit-receipts.js";
import { analyzeImageTextContrast, compareBrandLogo, type LogoVisualComparison } from "../lib/gemini.js";
import { buildImageTextContrastReport, type ImageTextContrastReport } from "../lib/image-text-contrast.js";
import { parseAccessibilityColorPairs } from "../lib/wcag-contrast.js";
import { sampleAllImageTextRegions } from "../lib/image-text-pixels.js";
import { createPiiMaskingSession } from "../lib/pii-masking.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

export const imageAuditRouter = Router();

const MAX_ALT_TEXT_LENGTH = 150;
const MIN_ALT_TEXT_LENGTH = 10;
const COLOR_DISTANCE_THRESHOLD = 75;

type ApprovedLogo = {
  id: string;
  name: string;
  format: string;
  secureUrl: string;
  publicId: string;
  expectedWordmark: string | null;
  description: string | null;
  isRequired: boolean;
};

async function downloadApprovedLogoReference(
  asset: ApprovedLogo,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const buffer = await downloadCloudinaryImage(asset.secureUrl);
  const mimeByFormat: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
  const mimeType = mimeByFormat[asset.format];
  if (!mimeType) throw new Error("The approved logo format is unsupported for visual comparison.");
  return { buffer: buffer, mimeType };
}

function notConfiguredLogoVerification() {
  return {
    outcome: "NOT_CONFIGURED" as const,
    confidence: "LOW" as const,
    logoDetected: false,
    wordmarkStatus: "NOT_CONFIGURED" as const,
    colorStatus: "NOT_CONFIGURED" as const,
    integrityStatus: "NOT_CONFIGURED" as const,
    summary:
      "No official logo reference is configured for this brand. Palette and alt-text checks can still run, but logo identity cannot be verified.",
    evidence: [] as string[],
    suggestions: [
      "A manager can upload the official primary logo in Brand Rulebook → Approved Brand Assets.",
    ],
    required: false,
    referenceLogo: null,
  };
}

function failedLogoVerification(asset: ApprovedLogo, message: string) {
  return {
    outcome: "NEEDS_REVIEW" as const,
    confidence: "LOW" as const,
    logoDetected: false,
    wordmarkStatus: "UNCLEAR" as const,
    colorStatus: "UNCLEAR" as const,
    integrityStatus: "UNCLEAR" as const,
    summary: message,
    evidence: [] as string[],
    suggestions: [
      "Retry the image audit or have a reviewer compare the campaign with the approved logo manually.",
    ],
    required: asset.isRequired,
    referenceLogo: {
      id: asset.id,
      name: asset.name,
      secureUrl: asset.secureUrl,
      expectedWordmark: asset.expectedWordmark,
      isRequired: asset.isRequired,
    },
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
    // A saved image adds submissionId to the three standard form fields.
    fields: 4,
  },
});

function hexToRgb(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;

  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

async function processImageAudit(req: Request, res: Response) {
  // Image pixels are not PII-redacted in this release. Require an explicit
  // acknowledgement before the image can be uploaded to Cloudinary or sent to Gemini.
  if (req.body?.privacyAcknowledged !== "true") {
    return res.status(400).json({
      error:
        "Confirm that the image contains no personal or confidential information, or has been manually redacted, before running Image Audit.",
    });
  }

  const requestedBrandProfileId = req.body?.brandProfileId;
  const submissionId = typeof req.body?.submissionId === "string" ? req.body.submissionId.trim() : "";
  const altText = typeof req.body?.altText === "string" ? req.body.altText.trim() : "";

  if (typeof requestedBrandProfileId !== "string" || !requestedBrandProfileId.trim()) {
    return res.status(400).json({
      error: "brandProfileId is required.",
    });
  }

  let imageBuffer: Buffer;
  let imageName: string;
  let existingAsset: { secureUrl: string; publicId: string } | null = null;

  if (req.file) {
    imageBuffer = req.file.buffer;
    imageName = req.file.originalname;
  } else {
    if (!submissionId) {
      return res.status(400).json({
        error: "Upload an image or provide a saved draft ID to re-audit its existing image.",
      });
    }

    const submission = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        creatorId: true,
        status: true,
        brandProfileId: true,
        imageName: true,
        imageUrl: true,
        imagePublicId: true,
      },
    });

    if (!submission) return res.status(404).json({ error: "Saved draft not found." });
    if (submission.creatorId !== req.authUser!.id) {
      return res.status(403).json({ error: "You do not own this saved draft." });
    }
    if (submission.status !== "DRAFT" && submission.status !== "CHANGES_REQUESTED") {
      return res
        .status(409)
        .json({ error: "Only drafts or submissions returned for changes can be re-audited." });
    }
    if (submission.brandProfileId !== requestedBrandProfileId) {
      return res.status(400).json({ error: "The requested brand profile does not match this draft." });
    }
    if (!submission.imageUrl || !submission.imagePublicId) {
      return res
        .status(409)
        .json({ error: "This draft does not have a saved campaign image. Upload an image first." });
    }

    imageBuffer = await downloadCloudinaryImage(submission.imageUrl);
    imageName = submission.imageName?.trim() || "saved-campaign-image";
    existingAsset = {
      secureUrl: submission.imageUrl,
      publicId: submission.imagePublicId,
    };
  }

  const brandProfileId = requestedBrandProfileId;
  if (altText.length > 1000) {
    return res.status(400).json({ error: "Image alt text must be 1,000 characters or fewer." });
  }

  const brand = await prisma.brandProfile.findUnique({
    where: { id: brandProfileId },
    include: {
      rules: { where: { isActive: true } },
      facts: { where: { isActive: true } },
      assets: { where: { assetType: "PRIMARY_LOGO" }, take: 1 },
    },
  });

  if (!brand) {
    return res.status(404).json({ error: "Brand profile not found." });
  }

  const metadata = await sharp(imageBuffer, {
    limitInputPixels: 40_000_000,
  })
    .metadata()
    .catch(() => null);
  if (!metadata) return res.status(415).json({ error: "Choose a valid JPG or PNG under 40 megapixels." });

  if (metadata.format !== "png" && metadata.format !== "jpeg") {
    return res.status(415).json({
      error: "Unsupported image content. Upload a valid PNG or JPEG file.",
    });
  }

  const dominantColors = await extractDominantColors(imageBuffer);
  if (!dominantColors.length) return res.status(400).json({ error: "Choose an image with visible content." });
  const approvedColors = brand.brandColors
    .filter((color) => hexToRgb(color) !== null)
    .map((color) => color.toUpperCase());

  const visualRuleCode = brand.rules.find((rule) => rule.category === "VISUAL")?.ruleCode ?? "VISUAL-01";

  const accessibilityRuleCode =
    brand.rules.find((rule) => rule.category === "ACCESSIBILITY" && rule.ruleCode !== "ACCESSIBILITY-02")
      ?.ruleCode ?? "ACCESSIBILITY-01";
  const textContrastRuleCode =
    brand.rules.find((rule) => rule.ruleCode === "ACCESSIBILITY-02")?.ruleCode ?? "ACCESSIBILITY-02";

  const palette = approvedColors
    .map((color) => ({ color, rgb: hexToRgb(color) }))
    .filter((item): item is { color: string; rgb: [number, number, number] } => item.rgb !== null);

  // Report each dominant color's closest approved swatch. Previously, the image
  // passed this check if ANY one dominant color matched, often just the white
  // background of a logo/photo while its other colors were far from the palette.
  const colorAnalysis = dominantColors.map((color) => {
    const rgb = hexToRgb(color);
    if (!rgb || palette.length === 0) {
      return {
        color,
        nearestApprovedColor: null as string | null,
        distance: null as number | null,
        matchesPalette: false,
      };
    }

    const nearest = palette
      .map((approved) => ({
        color: approved.color,
        distance: colorDistance(rgb, approved.rgb),
      }))
      .sort((a, b) => a.distance - b.distance)[0];

    return {
      color,
      nearestApprovedColor: nearest?.color ?? null,
      distance: nearest ? Math.round(nearest.distance) : null,
      matchesPalette: Boolean(nearest && nearest.distance <= COLOR_DISTANCE_THRESHOLD),
    };
  });

  const findings: ImageFinding[] = [];
  const offPaletteColors = colorAnalysis.filter((item) => !item.matchesPalette);

  if (approvedColors.length === 0) {
    findings.push({
      category: "VISUAL",
      severity: "WARNING",
      title: "No approved brand palette configured",
      message: "The image was processed, but no valid brand colors are available for comparison.",
      evidence: dominantColors.join(", "),
      suggestion: "Add approved six-digit hex colors to the brand profile.",
      ruleCode: visualRuleCode,
      confidence: "Deterministic Match",
    });
  } else if (offPaletteColors.length > 0) {
    findings.push({
      category: "VISUAL",
      severity: "WARNING",
      title: "Colors outside the brand palette",
      message: `${offPaletteColors.length} of ${colorAnalysis.length} main colors differ from the approved colors.`,
      evidence: offPaletteColors
        .map(
          (item) =>
            `${item.color} (nearest ${item.nearestApprovedColor ?? "no match"}, distance ${item.distance ?? "n/a"})`,
        )
        .join("; "),
      suggestion: "Use a closer brand color, or explain why you chose this one.",
      ruleCode: visualRuleCode,
      confidence: "Deterministic Match",
    });
  }

  if (!altText) {
    findings.push({
      category: "ACCESSIBILITY",
      severity: "ERROR",
      title: "Image alt text is missing",
      message: "No alternative text was supplied for this campaign image.",
      evidence: imageName,
      suggestion: "Add concise alternative text describing the meaningful information in the image.",
      ruleCode: accessibilityRuleCode,
      confidence: "Deterministic Match",
    });
  } else if (altText.length < MIN_ALT_TEXT_LENGTH) {
    findings.push({
      category: "ACCESSIBILITY",
      severity: "WARNING",
      title: "Image alt text may be too short",
      message: `Alt text contains ${altText.length} characters; the configured minimum is ${MIN_ALT_TEXT_LENGTH}.`,
      evidence: altText,
      suggestion: "Describe the image's meaningful content in a little more detail.",
      ruleCode: accessibilityRuleCode,
      confidence: "Deterministic Match",
    });
  } else if (altText.length > MAX_ALT_TEXT_LENGTH) {
    findings.push({
      category: "ACCESSIBILITY",
      severity: "WARNING",
      title: "Image alt text is too long",
      message: `Alt text contains ${altText.length} characters; the configured maximum is ${MAX_ALT_TEXT_LENGTH}.`,
      evidence: altText,
      suggestion: "Shorten the description to its essential information.",
      ruleCode: accessibilityRuleCode,
      confidence: "Deterministic Match",
    });
  } else if (
    /^(?:image|photo|picture|graphic|banner|logo|logo image|product image|image file|photo image|company logo|brand logo)$/i.test(
      altText.replace(/\s+/g, " ").trim(),
    )
  ) {
    findings.push({
      category: "ACCESSIBILITY",
      severity: "WARNING",
      title: "Alt text is too generic",
      message:
        "This label identifies the asset type but does not describe the meaningful content or purpose of the image.",
      evidence: altText,
      suggestion:
        "Describe what the image communicates. For a logo, identify the brand and any meaningful text shown in the image.",
      ruleCode: accessibilityRuleCode,
      confidence: "Deterministic Match",
    });
  }

  const accessibilityPairs = parseAccessibilityColorPairs(brand.accessibilityPairs);
  let textContrastAnalysis: ImageTextContrastReport;
  try {
    const visionResult = await analyzeImageTextContrast(
      imageBuffer,
      metadata.format === "jpeg" ? "image/jpeg" : `image/${metadata.format}`,
    );
    const pixelImage = await sharp(imageBuffer, {
      limitInputPixels: 40_000_000,
    })
      .rotate()
      .toColourspace("srgb")
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixelMeasurements = sampleAllImageTextRegions(
      {
        data: pixelImage.data,
        width: pixelImage.info.width,
        height: pixelImage.info.height,
        channels: pixelImage.info.channels,
      },
      visionResult.regions,
    );
    textContrastAnalysis = buildImageTextContrastReport(visionResult, accessibilityPairs, pixelMeasurements);
    if (textContrastAnalysis.status === "NEEDS_REVIEW" && textContrastAnalysis.regions.length === 0) {
      findings.push({
        category: "ACCESSIBILITY",
        severity: "WARNING",
        title: "Visible text needs manual contrast review",
        message: "Text may be present, but we could not locate it reliably.",
        evidence: textContrastAnalysis.summary,
        suggestion: "Check the text against its background in the exported image.",
        ruleCode: textContrastRuleCode,
        confidence: "Manual review required",
      });
    }

    findings.push(...contrastFindings(textContrastAnalysis.regions, textContrastRuleCode));
  } catch {
    textContrastAnalysis = {
      status: "UNAVAILABLE",
      standardsConfigured: Boolean(accessibilityPairs?.length),
      summary:
        "Text-region location or pixel sampling could not be completed. The image was retained for the other audit checks; a reviewer should inspect visible text contrast manually.",
      regions: [],
    };
    findings.push({
      category: "ACCESSIBILITY",
      severity: "WARNING",
      title: "Text contrast screening unavailable",
      message: "We could not measure the contrast in this image.",
      evidence: "The contrast check could not be completed.",
      suggestion: "Try again or check the text against its background by hand.",
      ruleCode: textContrastRuleCode,
      confidence: "Manual review required",
    });
  }

  const configuredLogo = (brand.assets?.[0] ?? null) as ApprovedLogo | null;
  let logoVerification:
    | ReturnType<typeof notConfiguredLogoVerification>
    | (LogoVisualComparison & {
        required: boolean;
        referenceLogo: {
          id: string;
          name: string;
          secureUrl: string;
          expectedWordmark: string | null;
          isRequired: boolean;
        };
      }) = notConfiguredLogoVerification();

  if (configuredLogo) {
    try {
      const reference = await downloadApprovedLogoReference(configuredLogo);
      const campaignMimeType =
        metadata.format === "jpeg" ? "image/jpeg" : metadata.format === "png" ? "image/png" : "image/webp";
      const logoTextPii = createPiiMaskingSession();
      const comparison = await compareBrandLogo(
        imageBuffer,
        campaignMimeType,
        reference.buffer,
        reference.mimeType,
        configuredLogo.expectedWordmark === null ? null : logoTextPii.mask(configuredLogo.expectedWordmark),
        configuredLogo.description === null ? null : logoTextPii.mask(configuredLogo.description),
      );
      const restoredComparison: LogoVisualComparison = {
        ...comparison,
        summary: logoTextPii.restore(comparison.summary),
        evidence: comparison.evidence.map((entry) => logoTextPii.restore(entry)),
        suggestions: comparison.suggestions.map((entry) => logoTextPii.restore(entry)),
      };
      logoVerification = {
        ...restoredComparison,
        required: configuredLogo.isRequired,
        referenceLogo: {
          id: configuredLogo.id,
          name: configuredLogo.name,
          secureUrl: configuredLogo.secureUrl,
          expectedWordmark: configuredLogo.expectedWordmark,
          isRequired: configuredLogo.isRequired,
        },
      };
    } catch {
      logoVerification = failedLogoVerification(configuredLogo, "Logo comparison needs manual review.");
    }

    const outcome = logoVerification.outcome;
    const mismatch = outcome === "MISMATCH" || (outcome === "NOT_DETECTED" && configuredLogo.isRequired);
    const shouldFlag = mismatch || outcome === "NEEDS_REVIEW";
    if (shouldFlag) {
      const severity: ImageFinding["severity"] = mismatch && configuredLogo.isRequired ? "ERROR" : "WARNING";
      findings.push({
        category: "VISUAL",
        severity,
        title:
          outcome === "NOT_DETECTED"
            ? "Required brand logo was not detected"
            : outcome === "MISMATCH"
              ? "Campaign logo may not match the approved reference"
              : "Brand logo needs manual review",
        message: logoVerification.summary,
        evidence: [
          `Reference: ${configuredLogo.name}`,
          `Expected wordmark: ${configuredLogo.expectedWordmark || "Not specified"}`,
          ...logoVerification.evidence,
        ]
          .join("; ")
          .slice(0, 2000),
        suggestion:
          logoVerification.suggestions.join(" ").slice(0, 2000) ||
          "Compare the campaign logo with the official reference.",
        ruleCode: visualRuleCode,
        confidence: `Gemini visual comparison · ${logoVerification.confidence.toLowerCase()} confidence`,
      });
    }
  }

  const asset = existingAsset ?? (await uploadImage(imageBuffer, "campaign-images").catch(() => null));
  if (!asset)
    return res
      .status(502)
      .json({ error: "Image storage is unavailable. Check the Cloudinary configuration and try again." });

  const auditResult = {
    asset: {
      secureUrl: asset.secureUrl,
      publicId: asset.publicId,
    },
    image: {
      name: imageName,
      format: metadata.format,
      width: metadata.width ?? null,
      height: metadata.height ?? null,
      dominantColors,
      approvedColors,
      colorAnalysis,
      altTextLength: altText.length,
      textContrastAnalysis,
    },
    totalFindings: findings.length,
    findings,
    logoVerification,
  };
  const auditReceipt = await prisma.auditReceipt.create({
    data: {
      id: createAuditReceiptId(),
      kind: "IMAGE",
      userId: req.authUser!.id,
      brandProfileId: brand.id,
      inputHash: imageAuditInputHash(asset, altText),
      configHash: auditConfigHash(brand, "IMAGE"),
      result: auditResult as unknown as Prisma.InputJsonValue,
    },
  });

  return res.json({ ...auditResult, auditReceiptId: auditReceipt.id });
}

imageAuditRouter.post("/", requireAuth, requireRoles("CREATOR"), (req, res) => {
  upload.single("image")(req, res, (uploadError) => {
    if (uploadError) {
      if (uploadError instanceof multer.MulterError) {
        const status = uploadError.code === "LIMIT_FILE_SIZE" ? 413 : 400;

        return res.status(status).json({
          error:
            uploadError.code === "LIMIT_FILE_SIZE"
              ? "Image exceeds the 5 MB upload limit."
              : "Invalid upload. Submit one image of at most 5 MB.",
        });
      }

      return res.status(400).json({ error: "Unable to process the upload." });
    }

    void processImageAudit(req, res).catch(() => {
      // Upload/provider exceptions can contain request details; never write them to logs.
      if (!res.headersSent) {
        res.status(500).json({ error: "Unable to audit the image." });
      }
    });
  });
});
