import crypto from "crypto";
import fs from "fs";
import type { NextFunction, Request, Response } from "express";
import { env } from "../../Shared/Config/env.js";
import {
  cancelAgreement,
  createOrReplaceAgreement,
  creatorAcceptAgreement,
  getConversationAgreementState,
  getTermsPayload,
} from "../Services/agreement.service.js";
import {
  completeDemoPayment,
  createPaymentOrder,
  handleRazorpayWebhook,
  verifyRazorpayPayment,
} from "../Services/payment.service.js";
import {
  approveProjectDelivery,
  getUserProjectById,
  listDisputesForAdmin,
  listUserProjects,
  raiseProjectDispute,
  releaseClearedProjectPayout,
  renewDeliverableReviewWindow,
  requestProjectRevision,
  resolveDisputeForAdmin,
  submitProjectDeliverable,
} from "../Services/project.service.js";
import {
  getCreatorPayoutSummary,
  setupCreatorPayoutAccount,
} from "../Services/routePayout.service.js";
import { getDashboardSummary } from "../Services/dashboard.service.js";
import {
  authorizeVaultMediaStream,
  cleanupUploadedVaultFiles,
  openProtectedReviewViewer,
} from "../Services/vaultReview.service.js";
import {
  submitDeliverableBodySchema,
  type ApproveProjectInput,
  type CancelAgreementInput,
  type CreateAgreementInput,
  type CreatorPayoutSetupInput,
  type RaiseDisputeInput,
  type RequestRevisionInput,
  type ResolveDisputeInput,
} from "../Validator/project.validator.js";

function extractAuditMeta(req: Request) {
  return {
    ip: req.ip || req.socket.remoteAddress || undefined,
    userAgent:
      typeof req.headers["user-agent"] === "string"
        ? req.headers["user-agent"]
        : undefined,
  };
}

export function getTermsController(_req: Request, res: Response) {
  return res.status(200).json({
    success: true,
    data: getTermsPayload(),
  });
}

export async function getConversationAgreementController(
  req: Request,
  res: Response
) {
  const result = await getConversationAgreementState(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.conversationId)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  return res.status(200).json({ success: true, data: result.agreement });
}

export async function createAgreementController(req: Request, res: Response) {
  const result = await createOrReplaceAgreement(
    req.auth!.sub,
    req.body as CreateAgreementInput,
    extractAuditMeta(req)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(201).json({
    success: true,
    message: "Agreement locked. Complete Payment Secured to enable /work-start.",
    data: result.agreement,
  });
}

export async function cancelAgreementController(req: Request, res: Response) {
  const { reason } = req.body as CancelAgreementInput;
  const result = await cancelAgreement(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.id),
    reason
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Agreement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Agreement cancelled.",
    data: result.agreement,
  });
}

export async function creatorAcceptAgreementController(
  req: Request,
  res: Response
) {
  const result = await creatorAcceptAgreement(
    req.auth!.sub,
    String(req.params.id),
    extractAuditMeta(req)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Agreement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Terms accepted — Project is now IN_PROGRESS!",
    data: {
      agreement: result.agreement,
      project: result.project,
    },
  });
}

export async function createPaymentOrderController(req: Request, res: Response) {
  const { agreementId } = req.body as { agreementId: string };
  const result = await createPaymentOrder(req.auth!.sub, agreementId);

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Agreement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(200).json({ success: true, data: result.order });
}

export async function verifyRazorpayPaymentController(req: Request, res: Response) {
  const result = await verifyRazorpayPayment(
    req.auth!.sub,
    req.body as {
      agreementId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Agreement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  if (result.status === "already_secured") {
    return res.status(200).json({
      success: true,
      message: "Payment already secured.",
      data: { agreement: result.agreement, payment: result.payment },
    });
  }
  return res.status(200).json({
    success: true,
    message: "Payment secured via Razorpay!",
    data: { agreement: result.agreement, payment: result.payment },
  });
}

export async function completeDemoPaymentController(req: Request, res: Response) {
  const { agreementId } = req.body as { agreementId: string };
  const result = await completeDemoPayment(req.auth!.sub, agreementId);

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Agreement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({
      success: false,
      error: "error" in result ? result.error : "Forbidden.",
    });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Payment secured! Creator can now run /work-start.",
    data: { agreement: result.agreement, payment: result.payment },
  });
}

export async function razorpayWebhookController(req: Request, res: Response) {
  const sig = req.headers["x-razorpay-signature"];
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(JSON.stringify(req.body ?? {}));

  const result = await handleRazorpayWebhook(
    rawBody,
    typeof sig === "string" ? sig : undefined
  );
  if (result.status === "unconfigured") {
    return res.status(503).json({ success: false, error: "Webhook not configured." });
  }
  if (result.status === "invalid_signature") {
    return res.status(400).json({ success: false, error: "Invalid webhook signature." });
  }
  if (result.status === "bad_payload" || result.status === "amount_mismatch") {
    return res.status(400).json({ success: false, error: "Invalid webhook payload." });
  }
  return res.status(200).json({ success: true });
}

export async function listProjectsController(req: Request, res: Response) {
  const projects = await listUserProjects(req.auth!.sub, req.auth!.role);
  return res.status(200).json({ success: true, data: projects });
}

export async function getProjectController(req: Request, res: Response) {
  const result = await getUserProjectById(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.id)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  return res.status(200).json({ success: true, data: result.project });
}

export async function submitDeliverableController(req: Request, res: Response) {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const parsed = submitDeliverableBodySchema.safeParse(req.body);
  if (!parsed.success) {
    cleanupUploadedVaultFiles(files);
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".") || "form";
      if (!fieldErrors[path]) fieldErrors[path] = [];
      fieldErrors[path].push(issue.message);
    }
    return res.status(400).json({
      success: false,
      error: "Please fix the errors below.",
      fieldErrors,
    });
  }

  const result = await submitProjectDeliverable(
    req.auth!.sub,
    String(req.params.id),
    parsed.data,
    files
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }

  return res.status(201).json({
    success: true,
    message: "Deliverable submitted into Protected Review Vault (48h preview active).",
    data: result.deliverable,
  });
}

export async function renewReviewLinkController(req: Request, res: Response) {
  const result = await renewDeliverableReviewWindow(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.id)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Deliverable not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Protected 48h review window renewed.",
    data: { reviewExpiresAt: result.reviewExpiresAt },
  });
}

export async function openReviewViewerController(req: Request, res: Response) {
  const result = await openProtectedReviewViewer(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.deliverableId)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Deliverable not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "expired") {
    return res.status(410).json({
      success: false,
      error: "This 48-hour protected review link has expired. Ask the creator or click Renew.",
      code: "REVIEW_EXPIRED",
      data: { expiredAt: result.expiredAt, projectId: result.projectId },
    });
  }
  return res.status(200).json({ success: true, data: result.viewer });
}

export async function streamVaultMediaController(req: Request, res: Response) {
  const token = decodeURIComponent(String(req.params.token || ""));
  const fileIndex = Number(req.params.fileIndex);
  const wantDownload = req.query.download === "1";

  if (!Number.isInteger(fileIndex) || fileIndex < 0) {
    return res.status(400).json({ success: false, error: "Invalid file index." });
  }

  const authResult = await authorizeVaultMediaStream(
    req.auth!.sub,
    req.auth!.role,
    token,
    fileIndex,
    wantDownload
  );

  if (authResult.status === "not_found") {
    return res.status(404).json({ success: false, error: "Media not found." });
  }
  if (authResult.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (authResult.status === "expired") {
    return res.status(410).json({ success: false, error: "Review access expired." });
  }

  const stat = fs.statSync(authResult.fullPath);
  const fileSize = stat.size;
  const safeName = authResult.originalName.replace(/["\\]/g, "_");
  const disposition = authResult.allowDownload
    ? `attachment; filename="${safeName}"`
    : `inline; filename="${safeName}"`;

  res.setHeader("Content-Type", authResult.mimeType);
  res.setHeader("Content-Disposition", disposition);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.removeHeader("X-Frame-Options");
  if (env.allowedOrigins.length > 0) {
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors 'self' ${env.allowedOrigins.join(" ")}`
    );
  }
  res.setHeader("Accept-Ranges", "bytes");

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      return res.status(416).end();
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || end < start) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
    res.setHeader("Content-Length", String(end - start + 1));
    return fs.createReadStream(authResult.fullPath, { start, end }).pipe(res);
  }

  res.setHeader("Content-Length", String(fileSize));
  return fs.createReadStream(authResult.fullPath).pipe(res);
}

export async function requestRevisionController(req: Request, res: Response) {
  const result = await requestProjectRevision(
    req.auth!.sub,
    String(req.params.id),
    req.body as RequestRevisionInput
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  return res.status(201).json({
    success: true,
    message: "Revision requested and deadline automatically extended.",
    data: result.revision,
  });
}

export async function approveProjectController(req: Request, res: Response) {
  const result = await approveProjectDelivery(
    req.auth!.sub,
    String(req.params.id),
    req.body as ApproveProjectInput,
    extractAuditMeta(req)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Final delivery approved! Original deliverables and links are now unlocked.",
    data: {
      approvalProofHash: result.approvalProofHash,
      clearanceEndsAt: result.clearanceEndsAt,
    },
  });
}

export async function raiseDisputeController(req: Request, res: Response) {
  const result = await raiseProjectDispute(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.id),
    req.body as RaiseDisputeInput
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(201).json({
    success: true,
    message: "Dispute opened. Project and payment are frozen for Admin review.",
    data: result.dispute,
  });
}

export function requireAdminSecret(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!env.ADMIN_API_SECRET) {
    return res.status(403).json({
      success: false,
      error: "Admin endpoints are disabled (ADMIN_API_SECRET not set).",
    });
  }
  const provided =
    typeof req.headers["x-admin-secret"] === "string"
      ? req.headers["x-admin-secret"]
      : "";

  const a = Buffer.from(provided);
  const b = Buffer.from(env.ADMIN_API_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({
      success: false,
      error: "Forbidden. Valid admin authorization required.",
    });
  }
  return next();
}

export async function adminListDisputesController(_req: Request, res: Response) {
  const disputes = await listDisputesForAdmin();
  return res.status(200).json({ success: true, data: disputes });
}

export async function adminResolveDisputeController(req: Request, res: Response) {
  const result = await resolveDisputeForAdmin(
    String(req.params.id),
    req.body as ResolveDisputeInput
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Dispute not found." });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Dispute resolved.",
    data: result.dispute,
  });
}

export async function getCreatorPayoutController(req: Request, res: Response) {
  const payout = await getCreatorPayoutSummary(req.auth!.sub);
  if (!payout) {
    return res.status(404).json({ success: false, error: "Creator not found." });
  }
  return res.status(200).json({ success: true, data: payout });
}

export async function setupCreatorPayoutController(req: Request, res: Response) {
  const result = await setupCreatorPayoutAccount(
    req.auth!.sub,
    req.body as CreatorPayoutSetupInput
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Creator not found." });
  }
  if (result.status === "provider_error") {
    return res.status(502).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Payout bank account & Razorpay Route profile saved!",
    data: result.payout,
  });
}

export async function releaseProjectPayoutController(req: Request, res: Response) {
  const result = await releaseClearedProjectPayout(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.id)
  );
  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  return res.status(200).json({
    success: true,
    message: "Payout released to creator's bank account!",
    data: result.payment,
  });
}

export async function getDashboardSummaryController(req: Request, res: Response) {
  const summary = await getDashboardSummary(req.auth!.sub, req.auth!.role);
  return res.status(200).json({ success: true, data: summary });
}
