import {
  contrastRatio,
  recommendAccessibleForeground,
  type AccessibilityColorPair,
  type AccessibilityRole,
} from "./wcag-contrast.js";

export type ImageTextBackgroundType = "SOLID" | "VARIABLE" | "TRANSPARENT" | "UNKNOWN";
export type ImageTextConfidence = "HIGH" | "MEDIUM" | "LOW";
export type ImageTextRole = AccessibilityRole | "UNKNOWN";

export interface NormalizedImageTextBounds {
  /** Coordinates use a 0–1000 scale relative to the EXIF-oriented image. */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DetectedImageTextRegion {
  text: string;
  role: ImageTextRole;
  textSize: "NORMAL" | "LARGE" | "UNKNOWN";
  confidence: ImageTextConfidence;
  location: string;
  note: string;
  bounds: NormalizedImageTextBounds | null;
}

export interface VisionImageTextResult {
  textDetected: boolean;
  regions: DetectedImageTextRegion[];
  summary: string;
}

export interface ImageTextPixelMeasurement {
  status: "MEASURED" | "MANUAL_REVIEW";
  foregroundHex: string;
  backgroundHex: string;
  backgroundType: ImageTextBackgroundType;
  note: string;
}

export interface ImageTextContrastRegion extends DetectedImageTextRegion {
  foregroundHex: string;
  backgroundHex: string;
  backgroundType: ImageTextBackgroundType;
  contrastRatio: number | null;
  targetRatio: number;
  evaluation: "PIXEL_PASS" | "PIXEL_FAIL" | "MANUAL_REVIEW";
  recommendedForeground: string | null;
  referencePair: { foregroundHex: string; backgroundHex: string } | null;
  measurement: "PIXEL_SAMPLE" | "MANUAL_REVIEW";
  measurementNote: string;
}

export interface ImageTextContrastReport {
  status: "ANALYZED" | "NO_TEXT_DETECTED" | "NEEDS_REVIEW" | "UNAVAILABLE";
  standardsConfigured: boolean;
  summary: string;
  regions: ImageTextContrastRegion[];
}

const normalized = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

// Compare after sampling so a borderline or failed check cannot disappear behind a pass.
function sameArea(a: ImageTextContrastRegion, b: ImageTextContrastRegion) {
  if (
    normalized(a.text) !== normalized(b.text) ||
    a.evaluation !== b.evaluation ||
    a.targetRatio !== b.targetRatio ||
    a.backgroundType !== b.backgroundType
  )
    return false;
  const x = a.bounds;
  const y = b.bounds;
  if (!x || !y) return !x && !y && normalized(a.location) === normalized(b.location) && a.role === b.role;
  const area = (box: NormalizedImageTextBounds) => (box.right - box.left) * (box.bottom - box.top);
  const overlap =
    Math.max(0, Math.min(x.right, y.right) - Math.max(x.left, y.left)) *
    Math.max(0, Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top));
  return overlap / (area(x) + area(y) - overlap) >= 0.85;
}

// A small guard band prevents borderline samples from being promoted to a pass
// when image encoding, resampling, or the AI-located crop introduces uncertainty.
const PIXEL_PASS_SAFETY_MARGIN = 0.15;

export function buildImageTextContrastReport(
  vision: VisionImageTextResult,
  accessibilityPairs: AccessibilityColorPair[] | null,
  pixelMeasurements: ImageTextPixelMeasurement[],
): ImageTextContrastReport {
  if (!vision.textDetected && vision.regions.length === 0) {
    return {
      status: "NO_TEXT_DETECTED",
      standardsConfigured: Boolean(accessibilityPairs?.length),
      summary:
        "No clearly visible text was located by the vision model. This does not verify that the image is free of text or inaccessible content.",
      regions: [],
    };
  }

  const sampled = vision.regions.slice(0, 20).map((region, index): ImageTextContrastRegion => {
    // Saved pairs are approved brand references, not exact image-colour rules.
    // For text, WCAG's threshold depends on rendered text size, not its semantic
    // label: normal/unknown text is 4.5:1; large text is 3:1. UI_ELEMENT's 3:1
    // target applies to non-text controls/graphics, not OCR-detected text labels.
    const referencePair =
      region.role === "UNKNOWN"
        ? null
        : (accessibilityPairs?.find((pair) => pair.role === region.role) ?? null);
    const targetRatio = region.textSize === "LARGE" ? 3 : 4.5;
    const measurement = pixelMeasurements[index] ?? {
      status: "MANUAL_REVIEW" as const,
      foregroundHex: "",
      backgroundHex: "",
      backgroundType: "UNKNOWN" as const,
      note: "No pixel measurement was returned for this detected text region.",
    };
    const contrast =
      measurement.status === "MEASURED"
        ? contrastRatio(measurement.foregroundHex, measurement.backgroundHex)
        : null;
    const evaluation: ImageTextContrastRegion["evaluation"] =
      measurement.status !== "MEASURED" || contrast === null
        ? "MANUAL_REVIEW"
        : contrast < targetRatio
          ? "PIXEL_FAIL"
          : contrast >= targetRatio + PIXEL_PASS_SAFETY_MARGIN
            ? "PIXEL_PASS"
            : "MANUAL_REVIEW";
    const recommendedForeground =
      evaluation === "PIXEL_FAIL"
        ? recommendAccessibleForeground(
            measurement.foregroundHex,
            measurement.backgroundHex,
            targetRatio + PIXEL_PASS_SAFETY_MARGIN,
          )
        : null;

    return {
      ...region,
      foregroundHex: measurement.foregroundHex,
      backgroundHex: measurement.backgroundHex,
      backgroundType: measurement.backgroundType,
      contrastRatio: contrast === null ? null : Math.round(contrast * 100) / 100,
      targetRatio,
      evaluation,
      recommendedForeground,
      referencePair: referencePair
        ? { foregroundHex: referencePair.foreground, backgroundHex: referencePair.background }
        : null,
      measurement: measurement.status === "MEASURED" ? "PIXEL_SAMPLE" : "MANUAL_REVIEW",
      measurementNote:
        evaluation === "MANUAL_REVIEW" && measurement.status === "MEASURED" && contrast !== null
          ? `${measurement.note} The measured ratio is within ${PIXEL_PASS_SAFETY_MARGIN.toFixed(2)} of the target, so the system requires manual confirmation rather than granting a pass.`
          : measurement.note,
    };
  });

  const regions: ImageTextContrastRegion[] = [];
  for (const region of sampled) {
    const existing = regions.findIndex((other) => sameArea(other, region));
    if (existing === -1) regions.push(region);
    else if ((region.contrastRatio ?? Infinity) < (regions[existing].contrastRatio ?? Infinity)) {
      regions[existing] = region;
    }
  }
  const failed = regions.filter((region) => region.evaluation === "PIXEL_FAIL").length;
  const manual = regions.filter((region) => region.evaluation === "MANUAL_REVIEW").length;
  const passed = regions.filter((region) => region.evaluation === "PIXEL_PASS").length;
  const status = manual > 0 || failed > 0 || regions.length === 0 ? "NEEDS_REVIEW" : "ANALYZED";
  const summary = `${passed} passed · ${failed} below target · ${manual} to check manually`;

  return {
    status,
    standardsConfigured: Boolean(accessibilityPairs?.length),
    summary: regions.length ? summary : "Check the visible text by hand.",
    regions,
  };
}
