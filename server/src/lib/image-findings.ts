import type { ImageTextContrastRegion } from "./image-text-contrast.js";

export type ImageFinding = {
  category: "VISUAL" | "ACCESSIBILITY";
  severity: "WARNING" | "ERROR";
  title: string;
  message: string;
  evidence: string;
  suggestion: string;
  ruleCode: string;
  confidence: string;
};

// Keep every measurement in the report. Only count one action per outcome.
export function contrastFindings(regions: ImageTextContrastRegion[], ruleCode: string): ImageFinding[] {
  const findings: ImageFinding[] = [];
  for (const kind of ["PIXEL_FAIL", "MANUAL_REVIEW"] as const) {
    const affected = regions.filter((region) => region.evaluation === kind);
    if (!affected.length) continue;
    const fail = kind === "PIXEL_FAIL";
    const areas = affected.length === 1 ? "1 text area" : `${affected.length} text areas`;
    findings.push({
      category: "ACCESSIBILITY",
      severity: "WARNING",
      title: fail ? "Measured text contrast is below target" : "Text contrast needs manual review",
      message: fail
        ? `Contrast was too low in ${areas}.`
        : `Check ${areas} by hand. The automatic check was inconclusive.`,
      evidence: affected
        .map((r) => {
          const ratio =
            r.contrastRatio === null ? "" : ` (${r.contrastRatio.toFixed(2)}:1, target ${r.targetRatio}:1)`;
          return `“${r.text}” · ${r.location || "Unknown location"}${ratio}`;
        })
        .join("\n"),
      suggestion: fail
        ? "Use a stronger text color or a solid background, then check the exported image again."
        : "Check the text against the lightest and darkest parts of its background.",
      ruleCode,
      confidence: fail ? "Measured from image" : "Needs review",
    });
  }
  return findings;
}
