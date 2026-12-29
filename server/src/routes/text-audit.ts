import { Router } from "express";
import type { AuditBrandConfiguration } from "../lib/audit-receipts.js";
import { prisma } from "../lib/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { auditConfigHash, createAuditReceiptId, sha256Text } from "../lib/audit-receipts.js";
import { refineMarketingCopy, runSemanticAudit, type SemanticFinding } from "../lib/gemini.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { createPiiMaskingSession } from "../lib/pii-masking.js";
import { collectTextFindings } from "../lib/text-findings.js";

export const textAuditRouter = Router();
textAuditRouter.use(requireAuth, requireRoles("CREATOR"));

function maskContext(
  brand: Pick<AuditBrandConfiguration, "rules" | "facts">,
  pii: ReturnType<typeof createPiiMaskingSession>,
) {
  const maskedRules = brand.rules.map(({ ruleCode, category, title, description }) => ({
    ruleCode,
    category,
    title: pii.mask(title),
    description: pii.mask(description),
  }));
  const maskedFacts = brand.facts.map(({ factCode, claim }) => ({
    factCode,
    claim: pii.mask(claim),
  }));

  return { maskedRules, maskedFacts };
}

textAuditRouter.post("/refine", async (req, res) => {
  const body: unknown = req.body;
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    !("brandProfileId" in body) ||
    typeof body.brandProfileId !== "string" ||
    !body.brandProfileId.trim() ||
    !("content" in body) ||
    typeof body.content !== "string" ||
    !body.content.trim() ||
    body.content.length > 20000
  ) {
    return res
      .status(400)
      .json({ error: "brandProfileId and content (up to 20,000 characters) are required." });
  }

  const payload = body as { brandProfileId: string; content: string };
  try {
    const brand = await prisma.brandProfile.findUnique({
      where: { id: payload.brandProfileId },
      include: { rules: { where: { isActive: true } }, facts: { where: { isActive: true } } },
    });
    if (!brand) return res.status(404).json({ error: "Brand profile not found." });

    const pii = createPiiMaskingSession();
    const maskedContent = pii.mask(payload.content);
    const { maskedRules, maskedFacts } = maskContext(brand, pii);

    // The model receives only masked campaign text and masked free-text brand context.
    // The reversible map remains request-scoped and is discarded after this response.
    const maskedRefinement = await refineMarketingCopy(maskedContent, maskedRules, maskedFacts);
    const refinedContent = pii.restore(maskedRefinement);
    return res.json({
      brand: { id: brand.id, name: brand.name },
      refinedContent,
      privacy: pii.summary(),
    });
  } catch {
    // Do not log provider errors here: SDK errors may include request details.
    console.error("Copy refinement failed.");
    return res
      .status(502)
      .json({ error: "Unable to refine copy. Check the Gemini configuration and try again." });
  }
});

textAuditRouter.post("/", async (req, res) => {
  const { brandProfileId, content } = req.body ?? {};

  if (
    typeof brandProfileId !== "string" ||
    typeof content !== "string" ||
    !brandProfileId.trim() ||
    !content.trim() ||
    content.length > 20000
  ) {
    return res.status(400).json({
      error: "brandProfileId and content are required.",
    });
  }

  try {
    const brand = await prisma.brandProfile.findUnique({
      where: { id: brandProfileId },
      include: {
        rules: { where: { isActive: true } },
        facts: { where: { isActive: true } },
      },
    });

    if (!brand) {
      return res.status(404).json({ error: "Brand profile not found." });
    }

    const pii = createPiiMaskingSession();
    let semanticFindings: SemanticFinding[] = [];
    let semanticStatus: "completed" | "unavailable" = "completed";
    const maskedContent = pii.mask(content);
    const { maskedRules, maskedFacts } = maskContext(brand, pii);

    try {
      const maskedFindings = await runSemanticAudit(maskedContent, maskedRules, maskedFacts);
      semanticFindings = maskedFindings.map((finding) => ({
        ...finding,
        title: pii.restore(finding.title),
        message: pii.restore(finding.message),
        evidence: pii.restore(finding.evidence),
        originalSpan: pii.restore(finding.originalSpan),
        suggestedSpan: pii.restore(finding.suggestedSpan),
        suggestion: pii.restore(finding.suggestion),
        confidence: pii.restore(finding.confidence),
      }));
    } catch {
      // Provider errors are intentionally not logged with request details.
      console.error("Gemini audit failed or returned an unsafe placeholder response.");
      semanticStatus = "unavailable";
    }

    const findings = collectTextFindings(
      content,
      brand.rules,
      brand.facts.map((fact) => fact.claim),
      semanticFindings,
    );
    const auditResult = {
      brand: { id: brand.id, name: brand.name },
      totalFindings: findings.length,
      findings,
      semanticStatus,
      privacy: pii.summary(),
    };
    const auditReceipt = await prisma.auditReceipt.create({
      data: {
        id: createAuditReceiptId(),
        kind: "TEXT",
        userId: req.authUser!.id,
        brandProfileId: brand.id,
        inputHash: sha256Text(content),
        configHash: auditConfigHash(brand, "TEXT"),
        result: auditResult as unknown as Prisma.InputJsonValue,
      },
    });

    return res.json({ ...auditResult, auditReceiptId: auditReceipt.id });
  } catch {
    console.error("Audit failed.");
    return res.status(500).json({ error: "Unable to audit content." });
  }
});
