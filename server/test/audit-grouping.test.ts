import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import type { SemanticFinding } from "../src/lib/gemini.js";
import { collectTextFindings } from "../src/lib/text-findings.js";
import { extractDominantColors } from "../src/lib/dominant-colors.js";
import { contrastFindings } from "../src/lib/image-findings.js";
import {
  buildImageTextContrastReport,
  type DetectedImageTextRegion,
  type ImageTextPixelMeasurement,
} from "../src/lib/image-text-contrast.js";
import { evaluateReleaseGate } from "../src/lib/release-gate.js";

const rule = {
  ruleCode: "TERM-01",
  category: "TERMINOLOGY",
  title: "Avoid guarantees",
  description: "Use factual wording.",
  pattern: "\\b(best|guarantees|finest)\\b",
};
function ai(
  evidence: string,
  severity: SemanticFinding["severity"] = "WARNING",
  ruleCode = rule.ruleCode,
): SemanticFinding {
  return {
    category: "CLAIM",
    severity,
    ruleCode,
    title: "Unsupported wording",
    message: "Verify this claim.",
    evidence,
    originalSpan: evidence,
    suggestedSpan: "warm",
    suggestion: "Check the wording.",
    confidence: "High",
  };
}

test("one terminology issue covers case variations, repeated matches and a wider AI quote", () => {
  const text = "The BEST shawl guarantees warmth. Best of the finest!";
  const result = collectTextFindings(
    text,
    [rule],
    [],
    [ai("BEST"), ai("The BEST shawl guarantees warmth.", "ERROR")],
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].severity, "ERROR");
  assert.match(result[0].evidence, /guarantees/);
  assert.match(result[0].evidence, /finest/);
  assert.equal(result[0].suggestedSpan, "");
  assert.equal(evaluateReleaseGate(result).highRiskFindings.length, 1);
});

test("same phrase with different rules stays distinct, strongest exact suggestion stays bound to its span", () => {
  const group = collectTextFindings(
    "Best deal or BEST  deal",
    [rule],
    [],
    [ai("Best deal"), ai("BEST  deal", "ERROR"), ai("Best deal", "WARNING", "TONE-01")],
  );
  assert.equal(group.length, 2);
  assert.equal(group[0].originalSpan, "BEST  deal");
  assert.equal(group[0].suggestedSpan, "warm");
  assert.equal(group[0].severity, "ERROR");
});

test("empty matches produce no issues and an AI hint never downgrades a rule", () => {
  const results = collectTextFindings("Best", [{ ...rule, pattern: "(?:)" }], [], []);
  assert.deepEqual(results, []);
  assert.equal(collectTextFindings("Best", [rule], [], [ai("Best", "INFO")])[0].severity, "WARNING");
});

test("equivalent amounts and percent labels match approved facts", () => {
  const text = "Save 15 percent. Was ₹2,499.00. Now ₹1,23,456.50.";
  assert.deepEqual(collectTextFindings(text, [], ["15% off", "₹2499", "₹123456.5"], []), []);
});

test("a price repeated by the model does not hide another price or percentage", () => {
  const results = collectTextFindings(
    "₹1,299 or ₹1299 or ₹299, save 50%",
    [],
    [],
    [ai("₹1299", "ERROR", "CLAIM-01")],
  );
  assert.deepEqual(
    results.map((f) => f.evidence),
    ["₹1299", "₹299", "50%"],
  );
  assert.equal(evaluateReleaseGate(results).warnings.length, 2);
});

test("duplicates cannot push high risk findings beyond the saved report limit", () => {
  const prices = Array.from({ length: 25 }, (_, i) => `₹${i + 10}`).join(" ");
  const report = collectTextFindings(`${prices} Best`, [rule], [], [ai("Best", "ERROR")]);
  assert.equal(report.length, 20);
  assert.equal(report[0].severity, "ERROR");
  assert.match(report[19].title, /7 more/);
});

const region = (top: number): DetectedImageTextRegion => ({
  text: "Winter",
  role: "BODY_TEXT",
  textSize: "NORMAL",
  confidence: "HIGH",
  location: `y${top}`,
  note: "",
  bounds: { left: 10, top, right: 260, bottom: top + 80 },
});
const measured: ImageTextPixelMeasurement = {
  status: "MEASURED",
  foregroundHex: "#AAAAAA",
  backgroundHex: "#FFFFFF",
  backgroundType: "SOLID",
  note: "",
};
const manual: ImageTextPixelMeasurement = {
  ...measured,
  status: "MANUAL_REVIEW",
  backgroundType: "VARIABLE",
};
test("overlapping duplicate detections collapse while separate text areas and measurements remain", () => {
  const report = buildImageTextContrastReport(
    {
      textDetected: true,
      summary: "",
      regions: [region(10), region(11), region(350), region(500), region(700), region(820)],
    },
    [],
    [manual, manual, manual, measured, measured, { ...measured, foregroundHex: "#000000" }],
  );
  assert.equal(report.regions.length, 5);
  const results = contrastFindings(report.regions, "ACCESSIBILITY-02");
  assert.equal(results.length, 2);
  assert.match(results[0].evidence, /y500.*\n.*y700/);
  assert.match(results[1].evidence, /y10.*\n.*y350/);
  assert.equal(
    evaluateReleaseGate([
      ...results,
      { category: "ACCESSIBILITY", severity: "ERROR", title: "Image alt text is missing" },
    ]).status,
    "BLOCKED",
  );
});

test("a pass in the same location cannot silence a lower measurement", () => {
  const report = buildImageTextContrastReport(
    { textDetected: true, summary: "", regions: [region(1), region(1)] },
    [],
    [{ ...measured, foregroundHex: "#000000" }, measured],
  );
  assert.equal(contrastFindings(report.regions, "ACCESSIBILITY-02").length, 1);
  assert.equal(report.status, "NEEDS_REVIEW");
});

test("transparent pixels and tiny edge artifacts do not add dominant colors", async () => {
  const pixels = Buffer.alloc(64 * 64 * 4);
  for (let i = 0; i < 2000; i++) pixels.set([0, 128, 0, 255], i * 4);
  pixels.set([255, 0, 0, 255], 0);
  const png = await sharp(pixels, { raw: { width: 64, height: 64, channels: 4 } })
    .png()
    .toBuffer();
  assert.deepEqual(await extractDominantColors(png), ["#008000"]);
});

test("AI quotes of one price merge, but two distinct prices remain visible at approval", () => {
  const findings = collectTextFindings(
    "Only ₹300 or ₹400",
    [],
    [],
    [
      ai("Only ₹300", "WARNING", "CLAIM-01"),
      ai("₹300", "ERROR", "CLAIM-01"),
      ai("₹400", "ERROR", "CLAIM-01"),
    ],
  );
  assert.equal(findings.length, 2);
  assert.equal(evaluateReleaseGate(findings).highRiskFindings.length, 2);
});
