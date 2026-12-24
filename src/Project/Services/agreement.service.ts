import type { Prisma } from "@prisma/client";
import { env } from "../../Shared/Config/env.js";
import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";
import {
  BRAND_TERMS_DOC,
  CREATOR_TERMS_DOC,
  TERMS_VERSION,
  formatInrFromPaise,
} from "../Constants/terms.js";
import { broadcastConversationEvent, createSystemMessageTx } from "../Utils/systemEvents.js";
import {
  holdRouteTransferForPayment,
  refundRazorpayPayment,
} from "./routePayout.service.js";
import type { CreateAgreementInput } from "../Validator/project.validator.js";

export interface RequestAuditMeta {
  ip?: string;
  userAgent?: string;
}

export function getTermsPayload() {
  return {
    version: TERMS_VERSION,
    business: BRAND_TERMS_DOC,
    creator: CREATOR_TERMS_DOC,
  };
}

export async function getConversationAgreementState(
  userId: string,
  role: UserRole,
  conversationId: string
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      businessId: true,
      creatorId: true,
      status: true,
      requirementId: true,
    },
  });

  if (!conv) return { status: "not_found" as const };
  const allowed =
    (role === "business" && conv.businessId === userId) ||
    (role === "creator" && conv.creatorId === userId);
  if (!allowed) return { status: "forbidden" as const };

  const activeOrLatest = await prisma.agreement.findFirst({
    where: { conversationId },
    orderBy: [{ createdAt: "desc" }],
    include: {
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
      project: {
        select: {
          id: true,
          status: true,
          deadline: true,
          revisionsIncluded: true,
          revisionsUsed: true,
          currentVersion: true,
          reviewDueAt: true,
          completedAt: true,
        },
      },
    },
  });

  return { status: "ok" as const, agreement: activeOrLatest };
}

export async function createOrReplaceAgreement(
  businessId: string,
  input: CreateAgreementInput,
  audit: RequestAuditMeta
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: input.conversationId },
    select: {
      id: true,
      businessId: true,
      creatorId: true,
      requirementId: true,
      workRequestId: true,
      status: true,
    },
  });

  if (!conv) return { status: "not_found" as const };
  if (conv.businessId !== businessId) return { status: "forbidden" as const };
  if (conv.status !== "ACCEPTED") {
    return {
      status: "bad_request" as const,
      error: "Accept the creator's work request before locking an agreement.",
    };
  }

  // Block creating/replacing if an agreement on this conversation is already funded/active/completed/disputed
  const blockingConvAgreement = await prisma.agreement.findFirst({
    where: {
      conversationId: conv.id,
      status: { in: ["PAYMENT_SECURED", "ACTIVE", "COMPLETED", "DISPUTED"] },
    },
    select: { id: true, status: true },
  });
  if (blockingConvAgreement) {
    return {
      status: "conflict" as const,
      error: `An agreement is already ${blockingConvAgreement.status.toLowerCase()} in this conversation.`,
    };
  }

  // Single-hire lock: prevent paying a second creator on the same requirement
  const otherFundedAgreement = await prisma.agreement.findFirst({
    where: {
      requirementId: conv.requirementId,
      conversationId: { not: conv.id },
      status: { in: ["PAYMENT_SECURED", "ACTIVE", "COMPLETED", "DISPUTED"] },
    },
    select: { id: true },
  });
  if (otherFundedAgreement) {
    return {
      status: "conflict" as const,
      error:
        "Another creator is already funded or active on this work requirement.",
    };
  }

  const agreedAmountPaise = Math.round(input.agreedAmountInr * 100);
  const platformFeePaise = 0;
  const creatorPayoutPaise = agreedAmountPaise - platformFeePaise;
  const deadline = new Date(input.deadline);

  const txResult = await prisma.$transaction(async (tx) => {
    const existingCount = await tx.agreement.count({
      where: { conversationId: conv.id },
    });

    await tx.agreement.updateMany({
      where: { conversationId: conv.id, status: "BRAND_APPROVED" },
      data: {
        status: "CANCELLED",
        cancelledReason: "Superseded by updated /work-on agreement terms",
        cancelledAt: new Date(),
      },
    });

    const agreement = await tx.agreement.create({
      data: {
        conversationId: conv.id,
        requirementId: conv.requirementId,
        workRequestId: conv.workRequestId,
        businessId: conv.businessId,
        creatorId: conv.creatorId,
        version: existingCount + 1,
        title: input.title,
        deliverables: input.deliverables,
        acceptanceCriteria: input.acceptanceCriteria || null,
        agreedAmountPaise,
        currency: "INR",
        platformFeePaise,
        creatorPayoutPaise,
        revisionsIncluded: input.revisionsIncluded,
        deadline,
        reviewWindowDays: 5,
        termsVersion: TERMS_VERSION,
        brandTermsHash: BRAND_TERMS_DOC.hash,
        brandAcceptedAt: new Date(),
        brandIp: audit.ip || null,
        brandUserAgent: audit.userAgent?.slice(0, 300) || null,
        status: "BRAND_APPROVED",
      },
      include: {
        payment: true,
        project: true,
      },
    });

    const message = await createSystemMessageTx(tx, {
      conversationId: conv.id,
      senderRole: "business",
      senderId: businessId,
      type: "SYSTEM_AGREEMENT",
      content: `/work-on Agreement v${agreement.version} locked for ${formatInrFromPaise(agreedAmountPaise)} (${input.revisionsIncluded} revisions included). Next step: Complete Payment Secured.`,
      metadata: {
        event: "AGREEMENT_BRAND_APPROVED",
        agreementId: agreement.id,
        version: agreement.version,
        title: agreement.title,
        agreedAmountPaise,
        amountLabel: formatInrFromPaise(agreedAmountPaise),
        deadline: agreement.deadline.toISOString(),
        revisionsIncluded: agreement.revisionsIncluded,
      } satisfies Prisma.InputJsonValue,
    });

    return { agreement, message };
  });

  broadcastConversationEvent(conv.id, conv.businessId, conv.creatorId, "message:new", txResult.message);
  broadcastConversationEvent(conv.id, conv.businessId, conv.creatorId, "agreement:updated", {
    conversationId: conv.id,
    agreement: txResult.agreement,
  });

  return { status: "ok" as const, agreement: txResult.agreement };
}

export async function cancelAgreement(
  userId: string,
  role: UserRole,
  agreementId: string,
  reason: string
) {
  const agreement = await prisma.agreement.findUnique({
    where: { id: agreementId },
    include: { payment: true },
  });

  if (!agreement) return { status: "not_found" as const };
  const allowed =
    (role === "business" && agreement.businessId === userId) ||
    (role === "creator" && agreement.creatorId === userId);
  if (!allowed) return { status: "forbidden" as const };

  if (role === "creator" && agreement.status === "BRAND_APPROVED") {
    return {
      status: "bad_request" as const,
      error: "Only the business can edit or cancel an unpaid agreement.",
    };
  }

  if (!["BRAND_APPROVED", "PAYMENT_SECURED"].includes(agreement.status)) {
    return {
      status: "conflict" as const,
      error:
        "This agreement is already active or finalized. Use /dispute if an issue arises.",
    };
  }

  const now = new Date();
  const hasSecuredPayment = agreement.payment?.status === "SECURED";

  const txResult = await prisma.$transaction(async (tx) => {
    const updatedAgreement = await tx.agreement.update({
      where: { id: agreementId },
      data: {
        status: "CANCELLED",
        cancelledReason: reason,
        cancelledAt: now,
      },
      include: { payment: true, project: true },
    });

    let updatedPayment = agreement.payment;
    if (hasSecuredPayment && agreement.payment) {
      updatedPayment = await tx.escrowPayment.update({
        where: { id: agreement.payment.id },
        data: {
          status:
            agreement.payment.provider === "DEMO" ? "REFUNDED" : "REFUND_PENDING",
          refundedAt: agreement.payment.provider === "DEMO" ? now : null,
        },
      });
    }

    await tx.requirement.updateMany({
      where: { id: agreement.requirementId, status: "IN_PROGRESS" },
      data: { status: "OPEN" },
    });

    const refundText = hasSecuredPayment
      ? agreement.payment?.provider === "DEMO"
        ? ` Secured payment (${formatInrFromPaise(agreement.agreedAmountPaise)}) has been refunded.`
        : ` Refund initiated for secured payment (${formatInrFromPaise(agreement.agreedAmountPaise)}).`
      : "";

    const actorLabel = role === "business" ? "Business cancelled" : "Creator declined";
    const message = await createSystemMessageTx(tx, {
      conversationId: agreement.conversationId,
      senderRole: role,
      senderId: userId,
      type: "SYSTEM_AGREEMENT",
      content: `${actorLabel} Agreement v${agreement.version} before work started (${reason}).${refundText}`,
      metadata: {
        event: "AGREEMENT_CANCELLED",
        agreementId: agreement.id,
        cancelledByRole: role,
        reason,
        refunded: hasSecuredPayment,
      } satisfies Prisma.InputJsonValue,
    });

    return {
      agreement: { ...updatedAgreement, payment: updatedPayment },
      payment: updatedPayment,
      message,
    };
  });

  if (hasSecuredPayment && agreement.payment) {
    await refundRazorpayPayment(agreement.payment.id, reason);
  }

  const latestPayment = agreement.payment
    ? await prisma.escrowPayment.findUnique({ where: { id: agreement.payment.id } })
    : null;

  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "agreement:updated",
    {
      conversationId: agreement.conversationId,
      agreement: { ...txResult.agreement, payment: latestPayment },
    }
  );
  if (latestPayment) {
    broadcastConversationEvent(
      agreement.conversationId,
      agreement.businessId,
      agreement.creatorId,
      "payment:updated",
      {
        conversationId: agreement.conversationId,
        payment: latestPayment,
      }
    );
  }

  return {
    status: "ok" as const,
    agreement: { ...txResult.agreement, payment: latestPayment },
  };
}

export async function creatorAcceptAgreement(
  creatorId: string,
  agreementId: string,
  audit: RequestAuditMeta
) {
  const agreement = await prisma.agreement.findUnique({
    where: { id: agreementId },
    include: {
      payment: true,
      project: true,
      creator: { select: { id: true, razorpayAccountId: true, payoutStatus: true } },
    },
  });

  if (!agreement) return { status: "not_found" as const };
  if (agreement.creatorId !== creatorId) return { status: "forbidden" as const };

  if (agreement.status === "ACTIVE" && agreement.project) {
    return {
      status: "conflict" as const,
      error: "You have already accepted and started this project.",
    };
  }

  if (
    agreement.status !== "PAYMENT_SECURED" ||
    agreement.payment?.status !== "SECURED"
  ) {
    return {
      status: "bad_request" as const,
      error:
        "Payment Secured must be completed by the business before you can run /work-start.",
    };
  }

  if (
    env.PAYMENT_MODE === "razorpay" &&
    (!agreement.creator.razorpayAccountId ||
      agreement.creator.payoutStatus === "NOT_CONFIGURED")
  ) {
    return {
      status: "bad_request" as const,
      error:
        "Please add your Bank Account & PAN in Creator Profile → Payout Details before starting a funded project.",
    };
  }

  if (agreement.payment && !agreement.payment.razorpayTransferId) {
    await holdRouteTransferForPayment(agreement.payment.id);
  }

  const now = new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    const updatedCount = await tx.agreement.updateMany({
      where: { id: agreementId, status: "PAYMENT_SECURED" },
      data: {
        status: "ACTIVE",
        creatorTermsHash: CREATOR_TERMS_DOC.hash,
        creatorAcceptedAt: now,
        creatorIp: audit.ip || null,
        creatorUserAgent: audit.userAgent?.slice(0, 300) || null,
      },
    });

    if (updatedCount.count === 0) {
      throw new Error("AGREEMENT_STATE_CHANGED");
    }

    const project = await tx.project.create({
      data: {
        agreementId: agreement.id,
        conversationId: agreement.conversationId,
        requirementId: agreement.requirementId,
        businessId: agreement.businessId,
        creatorId: agreement.creatorId,
        status: "IN_PROGRESS",
        deadline: agreement.deadline,
        revisionsIncluded: agreement.revisionsIncluded,
        startedAt: now,
      },
    });

    await tx.requirement.updateMany({
      where: { id: agreement.requirementId },
      data: { status: "IN_PROGRESS" },
    });

    const refreshedAgreement = await tx.agreement.findUnique({
      where: { id: agreement.id },
      include: { payment: true, project: true },
    });

    const message = await createSystemMessageTx(tx, {
      conversationId: agreement.conversationId,
      senderRole: "creator",
      senderId: creatorId,
      type: "SYSTEM_PROJECT",
      content: `/work-start accepted! Creator signed terms and started "${agreement.title}". Deadline: ${agreement.deadline.toLocaleDateString("en-IN")}.`,
      metadata: {
        event: "PROJECT_STARTED",
        agreementId: agreement.id,
        projectId: project.id,
        deadline: project.deadline.toISOString(),
        revisionsIncluded: project.revisionsIncluded,
      } satisfies Prisma.InputJsonValue,
    });

    return { agreement: refreshedAgreement, project, message };
  });

  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "agreement:updated",
    {
      conversationId: agreement.conversationId,
      agreement: txResult.agreement,
    }
  );
  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "project:updated",
    {
      conversationId: agreement.conversationId,
      projectId: txResult.project.id,
      status: txResult.project.status,
    }
  );

  return {
    status: "ok" as const,
    agreement: txResult.agreement,
    project: txResult.project,
  };
}
