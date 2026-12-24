import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";

export async function getDashboardSummary(userId: string, role: UserRole) {
  if (role === "business") {
    const [
      payments,
      openRequirementsCount,
      activeProjectsCount,
      completedProjectsCount,
      pendingRequestsCount,
    ] = await Promise.all([
      prisma.escrowPayment.findMany({
        where: { businessId: userId },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          agreement: {
            select: {
              title: true,
              project: { select: { id: true } },
            },
          },
          creator: {
            select: { id: true, fullName: true, displayName: true },
          },
        },
      }),
      prisma.requirement.count({
        where: { businessId: userId, status: "OPEN" },
      }),
      prisma.project.count({
        where: {
          businessId: userId,
          status: {
            in: ["IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "REVISION_REQUESTED"],
          },
        },
      }),
      prisma.project.count({
        where: { businessId: userId, status: "COMPLETED" },
      }),
      prisma.conversation.count({
        where: { businessId: userId, status: "PENDING" },
      }),
    ]);

    let totalSpentPaise = 0;
    let paymentSecuredPaise = 0;
    let releasedPaise = 0;
    let refundedPaise = 0;

    for (const p of payments) {
      if (["SECURED", "RELEASE_PENDING", "RELEASED"].includes(p.status)) {
        totalSpentPaise += p.amountPaise;
      }
      if (["SECURED", "RELEASE_PENDING"].includes(p.status)) {
        paymentSecuredPaise += p.amountPaise;
      }
      if (p.status === "RELEASED") {
        releasedPaise += p.amountPaise;
      }
      if (p.status === "REFUNDED") {
        refundedPaise += p.amountPaise;
      }
    }

    return {
      role: "business" as const,
      stats: {
        totalSpentPaise,
        paymentSecuredPaise,
        releasedPaise,
        refundedPaise,
        openRequirementsCount,
        activeProjectsCount,
        completedProjectsCount,
        pendingRequestsCount,
      },
      ledger: payments.map((p) => ({
        id: p.id,
        createdAt: p.createdAt.toISOString(),
        projectId: p.agreement.project?.id ?? null,
        title: p.agreement.title,
        counterpartName: p.creator.displayName || p.creator.fullName,
        amountPaise: p.amountPaise,
        currency: p.currency,
        provider: p.provider,
        status: p.status,
        paidAt: p.paidAt?.toISOString() ?? null,
        clearanceEndsAt: p.clearanceEndsAt?.toISOString() ?? null,
        releasedAt: p.releasedAt?.toISOString() ?? null,
        refundedAt: p.refundedAt?.toISOString() ?? null,
        razorpayPaymentId: p.razorpayPaymentId,
        razorpayTransferId: p.razorpayTransferId,
        razorpayRefundId: p.razorpayRefundId,
      })),
    };
  }

  const [
    creator,
    payments,
    activeProjectsCount,
    completedProjectsCount,
    pendingInvitesCount,
    sentRequestsCount,
    reviewAgg,
  ] = await Promise.all([
    prisma.creator.findUnique({
      where: { id: userId },
      select: { payoutStatus: true },
    }),
    prisma.escrowPayment.findMany({
      where: { creatorId: userId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        agreement: {
          select: {
            title: true,
            project: { select: { id: true } },
          },
        },
        business: {
          select: { id: true, businessName: true },
        },
      },
    }),
    prisma.project.count({
      where: {
        creatorId: userId,
        status: {
          in: ["IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "REVISION_REQUESTED"],
        },
      },
    }),
    prisma.project.count({
      where: { creatorId: userId, status: "COMPLETED" },
    }),
    prisma.workInvite.count({
      where: {
        creatorId: userId,
        requirement: {
          status: "OPEN",
          workRequests: { none: { creatorId: userId } },
        },
      },
    }),
    prisma.workRequest.count({
      where: { creatorId: userId, status: "PENDING" },
    }),
    prisma.projectReview.aggregate({
      where: { revieweeRole: "creator", revieweeId: userId },
      _avg: { rating: true },
      _count: { id: true },
    }),
  ]);

  let totalEarnedPaise = 0;
  let pendingReleasePaise = 0;
  let securedInProgressPaise = 0;

  for (const p of payments) {
    if (p.status === "RELEASED") {
      totalEarnedPaise += p.amountPaise;
    } else if (p.status === "RELEASE_PENDING") {
      pendingReleasePaise += p.amountPaise;
    } else if (p.status === "SECURED") {
      securedInProgressPaise += p.amountPaise;
    }
  }

  return {
    role: "creator" as const,
    stats: {
      totalEarnedPaise,
      pendingReleasePaise,
      securedInProgressPaise,
      activeProjectsCount,
      completedProjectsCount,
      pendingInvitesCount,
      sentRequestsCount,
      averageRating: reviewAgg._avg.rating
        ? Math.round(reviewAgg._avg.rating * 10) / 10
        : null,
      reviewCount: reviewAgg._count.id,
      payoutStatus: creator?.payoutStatus ?? "NOT_CONFIGURED",
    },
    ledger: payments.map((p) => ({
      id: p.id,
      createdAt: p.createdAt.toISOString(),
      projectId: p.agreement.project?.id ?? null,
      title: p.agreement.title,
      counterpartName: p.business.businessName,
      amountPaise: p.amountPaise,
      currency: p.currency,
      provider: p.provider,
      status: p.status,
      paidAt: p.paidAt?.toISOString() ?? null,
      clearanceEndsAt: p.clearanceEndsAt?.toISOString() ?? null,
      releasedAt: p.releasedAt?.toISOString() ?? null,
      refundedAt: p.refundedAt?.toISOString() ?? null,
      razorpayPaymentId: p.razorpayPaymentId,
      razorpayTransferId: p.razorpayTransferId,
      razorpayRefundId: p.razorpayRefundId,
    })),
  };
}
