import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { auditConfigHash, imageAuditInputHash, sha256Text } from "../lib/audit-receipts.js";
import {
  canonicalJson,
  verifyReleasePassportHash,
  type ReleasePassportSnapshot,
} from "../lib/release-passport.js";
export const passportRouter = Router();
// Public, read-only verification for a release passport. Only summary metadata and hashes are exposed.
passportRouter.get("/:passportId/verify", async (req, res) => {
  try {
    const passportId = req.params.passportId;
    const passport = await prisma.releasePassport.findUnique({
      where: { id: passportId },
      include: {
        submission: {
          include: {
            brandProfile: {
              include: {
                rules: { where: { isActive: true } },
                facts: { where: { isActive: true } },
                assets: { where: { assetType: "PRIMARY_LOGO" }, take: 1 },
              },
            },
          },
        },
      },
    });

    if (!passport) return res.status(404).json({ valid: false, status: "NOT_FOUND" });

    const submission = passport.submission;
    const snapshot = passport.snapshot as unknown as ReleasePassportSnapshot;
    const brand = submission.brandProfile;
    const contentHash = sha256Text(submission.contentText);
    const currentImageInputHash =
      submission.imageUrl && submission.imagePublicId
        ? imageAuditInputHash(
            { secureUrl: submission.imageUrl, publicId: submission.imagePublicId },
            submission.imageAltText ?? "",
          )
        : null;
    const textReceipt = submission.textAuditReceiptId
      ? await prisma.auditReceipt.findUnique({ where: { id: submission.textAuditReceiptId } })
      : null;
    const imageReceipt = submission.imageAuditReceiptId
      ? await prisma.auditReceipt.findUnique({ where: { id: submission.imageAuditReceiptId } })
      : null;

    const textConfigHash = auditConfigHash(brand, "TEXT");
    const imageConfigHash = auditConfigHash(brand, "IMAGE");
    const snapshotShapeValid = Boolean(
      snapshot &&
      snapshot.schemaVersion === 1 &&
      snapshot.campaign &&
      snapshot.audit &&
      snapshot.audit.text &&
      snapshot.approval,
    );
    const passportSecret = process.env.RELEASE_PASSPORT_SECRET || process.env.JWT_SECRET || "";
    const passportIntegrityValid =
      snapshotShapeValid &&
      passportSecret.length >= 32 &&
      verifyReleasePassportHash(snapshot, passport.passportHash, passportSecret);
    const textAuditValid = Boolean(
      snapshotShapeValid &&
      textReceipt &&
      textReceipt.kind === "TEXT" &&
      textReceipt.userId === submission.creatorId &&
      textReceipt.brandProfileId === submission.brandProfileId &&
      textReceipt.id === snapshot.audit.text.receiptId &&
      textReceipt.inputHash === snapshot.audit.text.inputHash &&
      textReceipt.inputHash === contentHash &&
      textReceipt.configHash === snapshot.audit.text.configHash &&
      textReceipt.configHash === textConfigHash &&
      sha256Text(canonicalJson(textReceipt.result)) === snapshot.audit.text.resultHash &&
      (textReceipt.result as Record<string, unknown>).semanticStatus === snapshot.audit.text.semanticStatus &&
      submission.textAuditReceiptId === snapshot.audit.text.receiptId,
    );
    const imageAuditValid =
      snapshotShapeValid && snapshot.audit.image === null
        ? !submission.imageUrl && !submission.imagePublicId && !submission.imageAuditReceiptId
        : Boolean(
            snapshotShapeValid &&
            snapshot.audit.image &&
            imageReceipt &&
            currentImageInputHash &&
            imageReceipt.kind === "IMAGE" &&
            imageReceipt.userId === submission.creatorId &&
            imageReceipt.brandProfileId === submission.brandProfileId &&
            imageReceipt.id === snapshot.audit.image.receiptId &&
            imageReceipt.inputHash === snapshot.audit.image.inputHash &&
            imageReceipt.inputHash === currentImageInputHash &&
            imageReceipt.configHash === snapshot.audit.image.configHash &&
            imageReceipt.configHash === imageConfigHash &&
            sha256Text(canonicalJson(imageReceipt.result)) === snapshot.audit.image.resultHash &&
            submission.imageAuditReceiptId === snapshot.audit.image.receiptId,
          );
    const campaignSnapshotValid = Boolean(
      snapshotShapeValid &&
      snapshot.campaign.submissionId === submission.id &&
      snapshot.campaign.title === submission.title &&
      snapshot.campaign.brandProfileId === submission.brandProfileId &&
      snapshot.campaign.brandName === brand.name &&
      snapshot.campaign.contentHash === contentHash &&
      snapshot.campaign.imageInputHash === currentImageInputHash,
    );
    const approvalSnapshotValid = Boolean(
      snapshotShapeValid &&
      snapshot.approval.decision === "APPROVED" &&
      submission.status === "APPROVED" &&
      submission.reviewerId === snapshot.approval.reviewerId,
    );
    const valid = Boolean(
      passportIntegrityValid &&
      textAuditValid &&
      imageAuditValid &&
      campaignSnapshotValid &&
      approvalSnapshotValid,
    );

    return res.json({
      valid,
      status: valid ? "VALID" : "INVALIDATED",
      passportId: passport.id,
      passportHash: passport.passportHash,
      issuedAt: passport.issuedAt,
      campaign: {
        title: snapshotShapeValid ? snapshot.campaign.title : submission.title,
        brandName: snapshotShapeValid ? snapshot.campaign.brandName : brand.name,
      },
      approval: snapshotShapeValid
        ? {
            reviewerName: snapshot.approval.reviewerName,
            approvedAt: snapshot.approval.approvedAt,
            decision: snapshot.approval.decision,
            override: snapshot.approval.override ?? null,
          }
        : null,
      checks: {
        passportSignature: passportIntegrityValid,
        campaignSnapshot: campaignSnapshotValid,
        textAuditReceipt: textAuditValid,
        imageAuditReceipt: snapshotShapeValid && snapshot.audit.image === null ? null : imageAuditValid,
        approvalState: approvalSnapshotValid,
      },
      audit: snapshotShapeValid
        ? {
            textSemanticStatus: snapshot.audit.text.semanticStatus,
            image: snapshot.audit.image ? "completed" : "not_applicable",
          }
        : null,
      message: valid
        ? "This release passport matches the approved campaign, audit receipts, and current brand rules."
        : "This release passport no longer matches the current campaign or brand configuration.",
    });
  } catch {
    return res.status(500).json({ error: "Unable to verify release passport." });
  }
});
