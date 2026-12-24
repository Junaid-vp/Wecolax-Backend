import type { Prisma } from "@prisma/client";
import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";
import { sendDeliveryApprovalReceiptEmail } from "../../Shared/Services/email.service.js";
import { dispatchBackgroundTasks } from "../../Shared/Utils/registration.js";
import { computeApprovalProofHash, formatInrFromPaise } from "../Constants/terms.js";
import { broadcastConversationEvent, createSystemMessageTx } from "../Utils/systemEvents.js";
import {
  refundRazorpayPayment,
  releaseRouteTransferForPayment,
} from "./routePayout.service.js";
import {
  encryptVaultPayload,
  signReviewToken,
  validateSafeExternalHttpsUrl,
  type SubmittedLinkRecord,
  type VaultFileRecord,
} from "../Utils/vaultCrypto.js";
import {
  cleanupUploadedVaultFiles,
  serializeDeliverable,
} from "./vaultReview.service.js";
import type {
  ApproveProjectInput,
  RaiseDisputeInput,
  RequestRevisionInput,
  ResolveDisputeInput,
  SubmitDeliverableBodyInput,
} from "../Validator/project.validator.js";

function isProjectParticipant(
  project: { businessId: string; creatorId: string },
  userId: string,
  role: UserRole
): boolean {
  return (
    (role === "business" && project.businessId === userId) ||
    (role === "creator" && project.creatorId === userId)
  );
}

const projectInclude = {
  requirement: {
    select: { id: true, title: true, category: true, budget: true },
  },
  agreement: {
    select: {
      id: true,
      version: true,
      title: true,
      deliverables: true,
      acceptanceCriteria: true,
      agreedAmountPaise: true,
      currency: true,
      revisionsIncluded: true,
      reviewWindowDays: true,
      termsVersion: true,
      brandAcceptedAt: true,
      creatorAcceptedAt: true,
      status: true,
      payment: {
        select: {
          id: true,
          status: true,
          provider: true,
          amountPaise: true,
          currency: true,
          paidAt: true,
          clearanceEndsAt: true,
          releasedAt: true,
          refundedAt: true,
        },
      },
    },
  },
  business: {
    select: { id: true, businessName: true, logoUrl: true, city: true, country: true },
  },
  creator: {
    select: {
      id: true,
      fullName: true,
      displayName: true,
      headline: true,
      profilePhotoUrl: true,
      city: true,
      country: true,
    },
  },
  deliverables: {
    orderBy: { version: "desc" as const },
  },
  revisions: {
    orderBy: { revisionNumber: "desc" as const },
  },
  disputes: {
    orderBy: { createdAt: "desc" as const },
  },
  reviews: {
    orderBy: { createdAt: "desc" as const },
  },
};

function formatProjectForViewer(
  project: Prisma.ProjectGetPayload<{ include: typeof projectInclude }>,
  viewerRole: UserRole
) {
  return {
    id: project.id,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    conversationId: project.conversationId,
    agreementId: project.agreementId,
    requirementId: project.requirementId,
    status: project.status,
    deadline: project.deadline.toISOString(),
    revisionsIncluded: project.revisionsIncluded,
    revisionsUsed: project.revisionsUsed,
    currentVersion: project.currentVersion,
    reviewDueAt: project.reviewDueAt?.toISOString() ?? null,
    startedAt: project.startedAt.toISOString(),
    completedAt: project.completedAt?.toISOString() ?? null,
    requirement: project.requirement,
    agreement: project.agreement,
    business: project.business,
    creator: project.creator,
    deliverables: project.deliverables.map((d) =>
      serializeDeliverable(d, project.status, viewerRole)
    ),
    revisions: project.revisions,
    disputes: project.disputes,
    reviews: project.reviews,
  };
}

export async function listUserProjects(userId: string, role: UserRole) {
  const rows = await prisma.project.findMany({
    where: role === "business" ? { businessId: userId } : { creatorId: userId },
    orderBy: { updatedAt: "desc" },
    include: projectInclude,
  });
  return rows.map((p) => formatProjectForViewer(p, role));
}

export async function getUserProjectById(
  userId: string,
  role: UserRole,
  projectId: string
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: projectInclude,
  });
  if (!project) return { status: "not_found" as const };
  if (!isProjectParticipant(project, userId, role)) {
    return { status: "forbidden" as const };
  }
  return { status: "ok" as const, project: formatProjectForViewer(project, role) };
}

export async function submitProjectDeliverable(
  creatorId: string,
  projectId: string,
  body: SubmitDeliverableBodyInput,
  files?: Express.Multer.File[]
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { agreement: { select: { reviewWindowDays: true, title: true } } },
  });

  if (!project) {
    cleanupUploadedVaultFiles(files);
    return { status: "not_found" as const };
  }
  if (project.creatorId !== creatorId) {
    cleanupUploadedVaultFiles(files);
    return { status: "forbidden" as const };
  }
  if (!["IN_PROGRESS", "REVISION_REQUESTED"].includes(project.status)) {
    cleanupUploadedVaultFiles(files);
    return {
      status: "bad_request" as const,
      error: `Cannot submit work while project status is ${project.status}.`,
    };
  }

  const vaultFiles: VaultFileRecord[] = (files ?? []).map((f) => ({
    storedName: f.filename,
    originalName: f.originalname.slice(0, 140),
    mimeType: f.mimetype,
    sizeBytes: f.size,
  }));

  const normalizedLinks: SubmittedLinkRecord[] = [];
  for (const item of body.links ?? []) {
    const check = validateSafeExternalHttpsUrl(item.url);
    if (!check.valid) {
      cleanupUploadedVaultFiles(files);
      return { status: "bad_request" as const, error: check.error };
    }
    normalizedLinks.push({
      label: item.label,
      url: check.normalizedUrl,
      host: check.host,
      kind: check.kind,
    });
  }

  if (vaultFiles.length === 0 && normalizedLinks.length === 0) {
    cleanupUploadedVaultFiles(files);
    return {
      status: "bad_request" as const,
      error: "Upload at least one file or provide a valid https:// deliverable link.",
    };
  }

  const nextVersion = project.currentVersion + 1;
  const now = new Date();
  const reviewDueAt = new Date(
    now.getTime() + (project.agreement.reviewWindowDays || 5) * 24 * 60 * 60 * 1000
  );
  const encryptedLinks =
    normalizedLinks.length > 0 ? encryptVaultPayload(normalizedLinks) : null;
  const linkDomains = normalizedLinks.map((l) => ({
    label: l.label,
    host: l.host,
    kind: l.kind,
  }));

  const txResult = await prisma.$transaction(async (tx) => {
    const createdDeliverable = await tx.deliverable.create({
      data: {
        projectId: project.id,
        submittedByCreatorId: creatorId,
        version: nextVersion,
        deliveryNote: body.deliveryNote,
        vaultFiles: vaultFiles as unknown as Prisma.InputJsonValue,
        encryptedLinks,
        linkDomains: linkDomains as unknown as Prisma.InputJsonValue,
      },
    });

    const { tokenHash, expiresAt } = signReviewToken(
      createdDeliverable.id,
      project.id,
      48
    );

    const deliverable = await tx.deliverable.update({
      where: { id: createdDeliverable.id },
      data: { reviewTokenHash: tokenHash, reviewExpiresAt: expiresAt },
    });

    await tx.project.update({
      where: { id: project.id },
      data: {
        status: "SUBMITTED_FOR_REVIEW",
        currentVersion: nextVersion,
        reviewDueAt,
      },
    });

    const assetCount = vaultFiles.length + normalizedLinks.length;
    const message = await createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: "creator",
      senderId: creatorId,
      type: "SYSTEM_DELIVERY",
      content: `/submit Deliverable v${nextVersion} uploaded (${assetCount} item${assetCount === 1 ? "" : "s"}). Protected 48h Review Link ready — original links unlock upon /approve.`,
      metadata: {
        event: "DELIVERABLE_SUBMITTED",
        projectId: project.id,
        deliverableId: deliverable.id,
        version: nextVersion,
        reviewExpiresAt: expiresAt.toISOString(),
        reviewDueAt: reviewDueAt.toISOString(),
      } satisfies Prisma.InputJsonValue,
    });

    return { deliverable, message };
  });

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
      status: "SUBMITTED_FOR_REVIEW",
    }
  );

  return {
    status: "ok" as const,
    deliverable: serializeDeliverable(
      txResult.deliverable,
      "SUBMITTED_FOR_REVIEW",
      "creator"
    ),
  };
}

export async function renewDeliverableReviewWindow(
  userId: string,
  role: UserRole,
  projectId: string
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      deliverables: { orderBy: { version: "desc" }, take: 1 },
    },
  });

  if (!project) return { status: "not_found" as const };
  if (!isProjectParticipant(project, userId, role)) return { status: "forbidden" as const };
  if (project.status !== "SUBMITTED_FOR_REVIEW") {
    return {
      status: "bad_request" as const,
      error: "Review window renewal is only available while work is under review.",
    };
  }

  const latest = project.deliverables[0];
  if (!latest) return { status: "not_found" as const };

  const { tokenHash, expiresAt } = signReviewToken(latest.id, project.id, 48);

  const txResult = await prisma.$transaction(async (tx) => {
    const updated = await tx.deliverable.update({
      where: { id: latest.id },
      data: { reviewTokenHash: tokenHash, reviewExpiresAt: expiresAt },
    });

    const message = await createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: role,
      senderId: userId,
      type: "SYSTEM_DELIVERY",
      content: `48-hour Protected Review Link renewed for Deliverable v${latest.version} (expires ${expiresAt.toLocaleString("en-IN")}).`,
      metadata: {
        event: "REVIEW_LINK_RENEWED",
        projectId: project.id,
        deliverableId: latest.id,
        version: latest.version,
        reviewExpiresAt: expiresAt.toISOString(),
      } satisfies Prisma.InputJsonValue,
    });

    return { updated, message };
  });

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
      status: project.status,
    }
  );

  return {
    status: "ok" as const,
    reviewExpiresAt: expiresAt.toISOString(),
  };
}

export async function requestProjectRevision(
  businessId: string,
  projectId: string,
  input: RequestRevisionInput
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      deliverables: { orderBy: { version: "desc" }, take: 1 },
    },
  });

  if (!project) return { status: "not_found" as const };
  if (project.businessId !== businessId) return { status: "forbidden" as const };
  if (project.status !== "SUBMITTED_FOR_REVIEW") {
    return {
      status: "bad_request" as const,
      error: "Revisions can only be requested when a deliverable is submitted for review.",
    };
  }

  if (project.revisionsUsed >= project.revisionsIncluded) {
    return {
      status: "bad_request" as const,
      error: `All ${project.revisionsIncluded} included revisions have been used. Approve the work or raise /dispute if it violates the agreed brief.`,
    };
  }

  const latest = project.deliverables[0];
  if (!latest) return { status: "not_found" as const };

  const previousDeadline = project.deadline;
  const extendedDeadline = new Date(
    Math.max(previousDeadline.getTime(), Date.now() + 48 * 60 * 60 * 1000)
  );
  const nextRevisionNum = project.revisionsUsed + 1;

  const txResult = await prisma.$transaction(async (tx) => {
    const revision = await tx.revisionRequest.create({
      data: {
        projectId: project.id,
        deliverableId: latest.id,
        requestedByBusinessId: businessId,
        revisionNumber: nextRevisionNum,
        instructions: input.instructions,
        previousDeadline,
        extendedDeadline,
      },
    });

    await tx.project.update({
      where: { id: project.id },
      data: {
        revisionsUsed: nextRevisionNum,
        status: "REVISION_REQUESTED",
        deadline: extendedDeadline,
        reviewDueAt: null,
      },
    });

    const message = await createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: "business",
      senderId: businessId,
      type: "SYSTEM_REVISION",
      content: `/revision requested (${nextRevisionNum}/${project.revisionsIncluded} used) on v${latest.version}: "${input.instructions.slice(0, 140)}${input.instructions.length > 140 ? "..." : ""}". Deadline extended to ${extendedDeadline.toLocaleDateString("en-IN")}.`,
      metadata: {
        event: "REVISION_REQUESTED",
        projectId: project.id,
        deliverableId: latest.id,
        revisionNumber: nextRevisionNum,
        revisionsIncluded: project.revisionsIncluded,
        extendedDeadline: extendedDeadline.toISOString(),
      } satisfies Prisma.InputJsonValue,
    });

    return { revision, message };
  });

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
      status: "REVISION_REQUESTED",
    }
  );

  return { status: "ok" as const, revision: txResult.revision };
}

export async function approveProjectDelivery(
  businessId: string,
  projectId: string,
  input: ApproveProjectInput,
  audit: { ip?: string; userAgent?: string }
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      agreement: { include: { payment: true } },
      business: { select: { id: true, email: true, businessName: true } },
      creator: { select: { id: true, fullName: true, displayName: true } },
      deliverables: { orderBy: { version: "desc" }, take: 1 },
    },
  });

  if (!project) return { status: "not_found" as const };
  if (project.businessId !== businessId) return { status: "forbidden" as const };
  if (project.status !== "SUBMITTED_FOR_REVIEW") {
    return {
      status: "bad_request" as const,
      error: "Only a submitted deliverable can be approved.",
    };
  }

  const latest = project.deliverables[0];
  if (!latest) return { status: "not_found" as const };

  const approvedAt = new Date();
  const approvedAtIso = approvedAt.toISOString();
  const clearanceEndsAt = new Date(approvedAt.getTime() + 48 * 60 * 60 * 1000);
  const approvalProofHash = computeApprovalProofHash({
    projectId: project.id,
    deliverableId: latest.id,
    version: latest.version,
    businessId,
    approvedAtIso,
  });

  const txResult = await prisma.$transaction(async (tx) => {
    const deliverable = await tx.deliverable.update({
      where: { id: latest.id },
      data: {
        isFinalApproved: true,
        approvedByBusinessId: businessId,
        approvedAt,
        approvedIp: audit.ip || null,
        approvedUserAgent: audit.userAgent?.slice(0, 300) || null,
        approvalProofHash,
      },
    });

    await tx.project.update({
      where: { id: project.id },
      data: {
        status: "COMPLETED",
        completedAt: approvedAt,
        reviewDueAt: null,
      },
    });

    await tx.agreement.update({
      where: { id: project.agreementId },
      data: { status: "COMPLETED" },
    });

    await tx.requirement.updateMany({
      where: { id: project.requirementId },
      data: { status: "COMPLETED" },
    });

    if (project.agreement.payment) {
      await tx.escrowPayment.update({
        where: { id: project.agreement.payment.id },
        data: {
          status: "RELEASE_PENDING",
          clearanceEndsAt,
        },
      });
    }

    const amountLabel = formatInrFromPaise(project.agreement.agreedAmountPaise);
    const message = await createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: "business",
      senderId: businessId,
      type: "SYSTEM_PROJECT",
      content: `/approve Final delivery v${latest.version} approved (${amountLabel} queued for release after 48h link clearance). Original deliverables are now unlocked!${input.feedback ? ` Note: "${input.feedback}"` : ""}`,
      metadata: {
        event: "PROJECT_APPROVED",
        projectId: project.id,
        deliverableId: latest.id,
        version: latest.version,
        approvalProofHash,
        approvedAt: approvedAtIso,
        clearanceEndsAt: clearanceEndsAt.toISOString(),
      } satisfies Prisma.InputJsonValue,
    });

    return { deliverable, message };
  });

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
      status: "COMPLETED",
    }
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "agreement:updated",
    {
      conversationId: project.conversationId,
      agreementId: project.agreementId,
      status: "COMPLETED",
    }
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "payment:updated",
    {
      conversationId: project.conversationId,
      status: "RELEASE_PENDING",
    }
  );

  dispatchBackgroundTasks("project-approval-receipt", [
    {
      name: "sendDeliveryApprovalReceiptEmail",
      run: () =>
        sendDeliveryApprovalReceiptEmail({
          email: project.business.email,
          businessName: project.business.businessName,
          projectTitle: project.agreement.title,
          creatorName: project.creator.displayName || project.creator.fullName,
          version: latest.version,
          amountLabel: formatInrFromPaise(project.agreement.agreedAmountPaise),
          approvedAtIso,
          proofHash: approvalProofHash,
        }),
    },
  ]);

  return {
    status: "ok" as const,
    approvalProofHash,
    clearanceEndsAt: clearanceEndsAt.toISOString(),
  };
}

export async function raiseProjectDispute(
  userId: string,
  role: UserRole,
  projectId: string,
  input: RaiseDisputeInput
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      agreement: { include: { payment: true } },
    },
  });

  if (!project) return { status: "not_found" as const };
  if (!isProjectParticipant(project, userId, role)) return { status: "forbidden" as const };

  if (project.status === "DISPUTED") {
    return { status: "conflict" as const, error: "A dispute is already open on this project." };
  }
  if (project.status === "CANCELLED") {
    return { status: "bad_request" as const, error: "Cancelled projects cannot be disputed." };
  }

  // Allow post-approval dispute ONLY for Business within the 48h clearance window (e.g. broken/revoked external link)
  if (project.status === "COMPLETED") {
    if (role !== "business") {
      return {
        status: "bad_request" as const,
        error: "Completed projects cannot be disputed by the creator after approval.",
      };
    }
    const payment = project.agreement.payment;
    const withinClearance = Boolean(
      payment &&
        payment.status === "RELEASE_PENDING" &&
        payment.clearanceEndsAt &&
        payment.clearanceEndsAt.getTime() > Date.now()
    );
    if (!withinClearance) {
      return {
        status: "bad_request" as const,
        error: "Dispute window has closed because the clearance period ended.",
      };
    }
  }

  // If Creator raises silent-review escalation, enforce the 5-day reviewDueAt timer
  if (
    role === "creator" &&
    input.reason === "BRAND_SILENT_REVIEW" &&
    project.reviewDueAt &&
    project.reviewDueAt.getTime() > Date.now()
  ) {
    return {
      status: "bad_request" as const,
      error: `The business review window is active until ${project.reviewDueAt.toLocaleString("en-IN")}.`,
    };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const dispute = await tx.dispute.create({
      data: {
        projectId: project.id,
        agreementId: project.agreementId,
        conversationId: project.conversationId,
        raisedByRole: role,
        raisedById: userId,
        reason: input.reason,
        evidenceNotes: input.evidenceNotes,
        status: "OPEN",
      },
    });

    await tx.project.update({
      where: { id: project.id },
      data: { status: "DISPUTED" },
    });

    await tx.agreement.update({
      where: { id: project.agreementId },
      data: { status: "DISPUTED" },
    });

    if (project.agreement.payment) {
      await tx.escrowPayment.update({
        where: { id: project.agreement.payment.id },
        data: { status: "DISPUTED" },
      });
    }

    const message = await createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: role,
      senderId: userId,
      type: "SYSTEM_DISPUTE",
      content: `/dispute opened by ${role === "business" ? "Business" : "Creator"} (${input.reason}). Funds & project frozen — WeColax Admin will review the locked agreement, full chat log, and submitted deliverables.`,
      metadata: {
        event: "DISPUTE_OPENED",
        disputeId: dispute.id,
        projectId: project.id,
        raisedByRole: role,
        reason: input.reason,
      } satisfies Prisma.InputJsonValue,
    });

    return { dispute, message };
  });

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
      status: "DISPUTED",
    }
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "payment:updated",
    {
      conversationId: project.conversationId,
      status: "DISPUTED",
    }
  );

  return { status: "ok" as const, dispute: txResult.dispute };
}

export async function listDisputesForAdmin() {
  return prisma.dispute.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      agreement: true,
      project: {
        include: {
          deliverables: true,
          revisions: true,
        },
      },
      conversation: {
        include: {
          messages: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  });
}

export async function resolveDisputeForAdmin(
  disputeId: string,
  input: ResolveDisputeInput
) {
  const dispute = await prisma.dispute.findUnique({
    where: { id: disputeId },
    include: { agreement: { include: { payment: true } }, project: true },
  });
  if (!dispute) return { status: "not_found" as const };
  if (!["OPEN", "UNDER_REVIEW"].includes(dispute.status)) {
    return { status: "conflict" as const, error: "Dispute is already resolved." };
  }

  const now = new Date();
  const txResult = await prisma.$transaction(async (tx) => {
    const resolved = await tx.dispute.update({
      where: { id: disputeId },
      data: {
        status: input.status,
        resolutionNote: input.resolutionNote,
        resolvedAt: now,
      },
    });

    const isRefund = input.status === "RESOLVED_REFUND_BRAND";
    await tx.project.update({
      where: { id: dispute.projectId },
      data: {
        status: isRefund ? "CANCELLED" : "COMPLETED",
        completedAt: now,
      },
    });

    await tx.agreement.update({
      where: { id: dispute.agreementId },
      data: { status: isRefund ? "CANCELLED" : "COMPLETED" },
    });

    if (dispute.agreement.payment) {
      await tx.escrowPayment.update({
        where: { id: dispute.agreement.payment.id },
        data: {
          status: isRefund
            ? dispute.agreement.payment.provider === "DEMO"
              ? "REFUNDED"
              : "REFUND_PENDING"
            : "RELEASED",
          ...(isRefund && dispute.agreement.payment.provider === "DEMO"
            ? { refundedAt: now }
            : {}),
          ...(!isRefund ? { releasedAt: now } : {}),
        },
      });
    }

    const message = await createSystemMessageTx(tx, {
      conversationId: dispute.conversationId,
      senderRole: "system",
      senderId: dispute.agreement.businessId,
      type: "SYSTEM_DISPUTE",
      content: `Dispute resolved by WeColax Admin (${input.status}): ${input.resolutionNote}`,
      metadata: {
        event: "DISPUTE_RESOLVED",
        disputeId: resolved.id,
        status: input.status,
      } satisfies Prisma.InputJsonValue,
    });

    return { resolved, message };
  });

  if (dispute.agreement.payment) {
    if (input.status === "RESOLVED_REFUND_BRAND") {
      await refundRazorpayPayment(
        dispute.agreement.payment.id,
        input.resolutionNote
      );
    } else if (input.status === "RESOLVED_RELEASE_CREATOR") {
      await releaseRouteTransferForPayment(dispute.agreement.payment.id);
    }
  }

  broadcastConversationEvent(
    dispute.conversationId,
    dispute.project.businessId,
    dispute.project.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    dispute.conversationId,
    dispute.project.businessId,
    dispute.project.creatorId,
    "project:updated",
    {
      conversationId: dispute.conversationId,
      projectId: dispute.projectId,
    }
  );

  return { status: "ok" as const, dispute: txResult.resolved };
}

export async function releaseClearedProjectPayout(
  userId: string,
  role: UserRole,
  projectId: string
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { agreement: { include: { payment: true } } },
  });

  if (!project) return { status: "not_found" as const };
  if (!isProjectParticipant(project, userId, role)) {
    return { status: "forbidden" as const };
  }
  const payment = project.agreement.payment;
  if (!payment) return { status: "not_found" as const };
  if (payment.status === "RELEASED") {
    return { status: "ok" as const, payment };
  }
  if (project.status !== "COMPLETED" || payment.status !== "RELEASE_PENDING") {
    return {
      status: "bad_request" as const,
      error: "Payout release is only available on approved projects awaiting clearance.",
    };
  }
  if (
    role === "creator" &&
    payment.clearanceEndsAt &&
    payment.clearanceEndsAt.getTime() > Date.now()
  ) {
    return {
      status: "bad_request" as const,
      error: `48-hour post-approval clearance window ends on ${payment.clearanceEndsAt.toLocaleString("en-IN")}.`,
    };
  }

  const releaseRes = await releaseRouteTransferForPayment(payment.id);
  if (!releaseRes.ok) {
    return {
      status: "bad_request" as const,
      error: releaseRes.error || "Failed to release Razorpay Route payout.",
    };
  }

  const updatedPayment = await prisma.escrowPayment.findUnique({
    where: { id: payment.id },
  });

  const msg = await prisma.$transaction((tx) =>
    createSystemMessageTx(tx, {
      conversationId: project.conversationId,
      senderRole: role,
      senderId: userId,
      type: "SYSTEM_PAYMENT",
      content:
        role === "business"
          ? `Business confirmed files received & released payout early (${formatInrFromPaise(payment.amountPaise)}) to creator's bank account.`
          : `Payout released (${formatInrFromPaise(payment.amountPaise)}) to creator's linked payout account.`,
      metadata: {
        event: "PAYOUT_RELEASED",
        projectId: project.id,
        paymentId: payment.id,
        releasedByRole: role,
      } satisfies Prisma.InputJsonValue,
    })
  );

  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "message:new",
    msg
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "payment:updated",
    {
      conversationId: project.conversationId,
      payment: updatedPayment,
    }
  );
  broadcastConversationEvent(
    project.conversationId,
    project.businessId,
    project.creatorId,
    "project:updated",
    {
      conversationId: project.conversationId,
      projectId: project.id,
    }
  );

  return { status: "ok" as const, payment: updatedPayment };
}
