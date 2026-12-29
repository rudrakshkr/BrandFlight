import type { SemanticFinding } from "./gemini.js";
import { findUnverifiedNumericClaims, numericKey } from "./numeric-claims.js";
import { findPiiRanges } from "./pii-masking.js";

type Rule = {
  ruleCode: string;
  category: string;
  title: string;
  description: string;
  pattern: string | null;
};
type Finding = Omit<SemanticFinding, "category"> & { category: string };
const priority = { ERROR: 3, WARNING: 2, INFO: 1 };
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const key = (f: Finding) => JSON.stringify([f.ruleCode, normalize(f.evidence)]);
const limit = 20; // parseFindings also enforces this receipt limit.

// Match whole excerpts only. "best" in "bestseller" and "9" in "99" are unrelated.
function containsExcerpt(text: string, excerpt: string) {
  if (!excerpt) return false;
  const word = /[\p{L}\p{N}_]/u;
  for (let i = text.indexOf(excerpt); i !== -1; i = text.indexOf(excerpt, i + 1)) {
    if (word.test(excerpt[0]) && word.test(text[i - 1] ?? "")) continue;
    if (word.test(excerpt.at(-1)!) && word.test(text[i + excerpt.length] ?? "")) continue;
    return true;
  }
  return false;
}

export function collectTextFindings(
  content: string,
  rules: readonly Rule[],
  approvedFacts: readonly string[],
  semantic: readonly SemanticFinding[],
): Finding[] {
  // Keep each suggestion attached to its exact source span, even after grouping.
  const unique = new Map<string, Finding>();
  function add(finding: Finding) {
    const id = key(finding);
    const old = unique.get(id);
    if (!old || priority[finding.severity] > priority[old.severity]) unique.set(id, finding);
  }
  const excluded = findPiiRanges(content);
  const claims = findUnverifiedNumericClaims(content, approvedFacts, excluded);
  const unsupported = new Set(claims.map(numericKey));
  const covered = new Map<string, Finding>();
  for (const finding of semantic) {
    if (!finding.evidence.trim() || !finding.title.trim() || !finding.message.trim()) continue;
    // Only map a quote to a numeric check when exactly one number identifies it.
    // A material claim or a sentence with several prices must stay separate.
    if (finding.ruleCode === "CLAIM-01") {
      const numbers = findUnverifiedNumericClaims(finding.evidence, []);
      const number = numbers.length === 1 ? numericKey(numbers[0]) : null;
      if (number && unsupported.has(number)) {
        const previous = covered.get(number);
        const current: Finding = finding.severity === "INFO" ? { ...finding, severity: "WARNING" } : finding;
        if (
          previous &&
          (numericKey(previous.evidence) === number || numericKey(current.evidence) === number)
        ) {
          if (priority[previous.severity] >= priority[current.severity]) continue;
          unique.delete(key(previous));
        }
        covered.set(number, current);
        add(current);
        continue;
      }
    }
    add(finding);
  }
  const modelResults = [...unique.values()];
  for (const rule of rules) {
    if (!rule.pattern) continue;
    let matches: string[];
    try {
      matches = content.match(new RegExp(rule.pattern, "gi")) ?? [];
    } catch {
      console.error(`Invalid regex configured for rule ${rule.ruleCode}`);
      continue;
    }
    const spans: string[] = [];
    const related = modelResults.filter((f) => f.ruleCode === rule.ruleCode);
    const seen = new Set<string>();
    for (const match of matches) {
      const term = normalize(match);
      if (!term || seen.has(term)) continue;
      seen.add(term);
      const covering = related.find((f) => containsExcerpt(normalize(f.evidence), term));
      if (covering) {
        if (covering.severity === "INFO") add({ ...covering, severity: "WARNING" });
      } else {
        spans.push(match);
      }
    }
    if (!spans.length) continue;
    add({
      category: rule.category,
      severity: "WARNING",
      title: rule.title,
      message: rule.description,
      evidence: spans.join(" · "),
      originalSpan: spans[0],
      suggestedSpan: "",
      suggestion: "Check the highlighted wording against the brand rules.",
      ruleCode: rule.ruleCode,
      confidence: "Rule match",
    });
  }

  for (const claim of claims) {
    if (covered.has(numericKey(claim))) continue;
    add({
      category: "CLAIM",
      severity: "WARNING",
      title: `Check the number “${claim}”`,
      message: "This number doesn't match an approved fact.",
      evidence: claim,
      originalSpan: claim,
      suggestedSpan: "",
      suggestion: "Confirm the figure before publishing.",
      ruleCode: "CLAIM-01",
      confidence: "Needs review",
    });
  }

  // One action per terminology rule. Keep every distinct phrase, even if
  // the model splits a single configured rule across several descriptions.
  for (const rule of rules) {
    if (rule.category !== "TERMINOLOGY" || !rule.pattern) continue;
    const group = [...unique.values()].filter((f) => f.ruleCode === rule.ruleCode);
    if (group.length < 2) continue;
    const strongest = group.reduce((a, b) => (priority[b.severity] > priority[a.severity] ? b : a));
    const excerpts = group
      .map((f) => f.evidence)
      .filter(
        (e, i, all) => !all.some((other, j) => i !== j && containsExcerpt(normalize(other), normalize(e))),
      );
    for (const item of group) unique.delete(key(item));
    add({
      ...strongest,
      category: rule.category,
      title: rule.title,
      message: rule.description,
      evidence: excerpts.join(" · "),
      suggestion: [...new Set(group.map((f) => f.suggestion).filter(Boolean))].join(" "),
      suggestedSpan: "",
    });
  }

  const results = [...unique.values()].sort((a, b) => priority[b.severity] - priority[a.severity]);
  // The release gate identifies issues by rule, severity, category and title.
  // Keep distinct spans with identical model titles distinguishable at approval.
  const titles = new Map<string, number>();
  for (const [i, finding] of results.entries()) {
    const id = JSON.stringify([
      finding.ruleCode,
      finding.category,
      finding.severity,
      normalize(finding.title),
    ]);
    const count = (titles.get(id) ?? 0) + 1;
    titles.set(id, count);
    if (count > 1) results[i] = { ...finding, title: `${finding.title.slice(0, 220)} (${count})` };
  }
  if (results.length <= limit) return results;
  const extra = results.slice(limit - 1);
  return [
    ...results.slice(0, limit - 1),
    {
      category: extra[0].category,
      severity: extra[0].severity,
      title: `${extra.length} more items need review`,
      message: "This report shows the first 19 issues in order of risk.",
      evidence: [...new Set(extra.map((f) => f.ruleCode))].join(", "),
      suggestion: "Fix the listed issues and run the audit again to see the rest.",
      ruleCode: "",
      originalSpan: "",
      suggestedSpan: "",
      confidence: "",
    },
  ];
}
