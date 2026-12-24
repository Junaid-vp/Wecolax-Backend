import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";
import { getCreatorRatingStats } from "../../Review/Services/review.service.js";
import {
  emitToConversation,
  emitToUser,
  isUserOnline,
} from "../Socket/socketHandler.js";
import type { SendMessageInput } from "../Validator/chat.validator.js";

function isParticipant(
  conv: { businessId: string; creatorId: string },
  userId: string,
  role: UserRole
): boolean {
  return (
    (role === "business" && conv.businessId === userId) ||
    (role === "creator" && conv.creatorId === userId)
  );
}

export async function listUserConversations(userId: string, role: UserRole) {
  const conversations = await prisma.conversation.findMany({
    where: role === "business" ? { businessId: userId } : { creatorId: userId },
    orderBy: { lastMessageAt: "desc" },
    include: {
      requirement: {
        select: {
          id: true,
          title: true,
          category: true,
          deliverables: true,
          budget: true,
          budgetType: true,
          maxRevisions: true,
          deadline: true,
          status: true,
        },
      },
      workRequest: {
        select: {
          id: true,
          proposalMessage: true,
          proposedPrice: true,
          deliveryTimeline: true,
          revisionsIncluded: true,
          status: true,
          createdAt: true,
        },
      },
      business: {
        select: {
          id: true,
          businessName: true,
          logoUrl: true,
          city: true,
          country: true,
          lastSeenAt: true,
        },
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
          lastSeenAt: true,
        },
      },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      agreements: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          agreedAmountPaise: true,
          revisionsIncluded: true,
          deadline: true,
          payment: { select: { status: true, amountPaise: true, provider: true } },
          project: {
            select: {
              id: true,
              status: true,
              revisionsUsed: true,
              revisionsIncluded: true,
              currentVersion: true,
            },
          },
        },
      },
      _count: {
        select: {
          messages: {
            where: {
              senderId: { not: userId },
              readAt: null,
            },
          },
        },
      },
    },
  });

  return Promise.all(
    conversations.map(async (conv) => {
      const counterpartRole: UserRole = role === "business" ? "creator" : "business";
      const counterpartId =
        role === "business" ? conv.creator.id : conv.business.id;
      const online = await isUserOnline(counterpartRole, counterpartId);

      return {
        id: conv.id,
        status: conv.status,
        lastMessageAt: conv.lastMessageAt,
        createdAt: conv.createdAt,
        requirement: conv.requirement,
        workRequest: conv.workRequest,
        counterpart:
          role === "business"
            ? {
                id: conv.creator.id,
                role: "creator" as const,
                name: conv.creator.displayName || conv.creator.fullName,
                subtitle: conv.creator.headline || "Creator",
                avatarUrl: conv.creator.profilePhotoUrl,
                city: conv.creator.city,
                country: conv.creator.country,
                online,
                lastSeenAt: conv.creator.lastSeenAt,
              }
            : {
                id: conv.business.id,
                role: "business" as const,
                name: conv.business.businessName,
                subtitle: conv.business.city
                  ? `${conv.business.city}, ${conv.business.country}`
                  : "Business",
                avatarUrl: conv.business.logoUrl,
                city: conv.business.city,
                country: conv.business.country,
                online,
                lastSeenAt: conv.business.lastSeenAt,
              },
        lastMessage: conv.messages[0] || null,
        latestAgreement: conv.agreements[0] || null,
        unreadCount: conv._count.messages,
      };
    })
  );
}

export async function getConversationMessages(
  userId: string,
  role: UserRole,
  conversationId: string
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      requirement: {
        select: {
          id: true,
          title: true,
          category: true,
          deliverables: true,
          budget: true,
          budgetType: true,
          maxRevisions: true,
          deadline: true,
          status: true,
        },
      },
      workRequest: true,
      agreements: {
        orderBy: { createdAt: "desc" },
        take: 1,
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
      },
      messages: {
        orderBy: { createdAt: "asc" },
        take: 100,
      },
    },
  });

  if (!conv) return { status: "not_found" as const };
  if (!isParticipant(conv, userId, role)) return { status: "forbidden" as const };

  return { status: "ok" as const, conversation: conv };
}

export async function respondToWorkRequest(
  businessId: string,
  conversationId: string,
  action: "ACCEPT" | "REJECT"
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      businessId: true,
      creatorId: true,
      workRequestId: true,
      status: true,
    },
  });

  if (!conv) return { status: "not_found" as const };
  if (conv.businessId !== businessId) return { status: "forbidden" as const };
  if (conv.status !== "PENDING") {
    return {
      status: "bad_request" as const,
      error: `Request has already been ${conv.status.toLowerCase()}.`,
    };
  }

  const nextStatus = action === "ACCEPT" ? "ACCEPTED" : "REJECTED";

  const updated = await prisma.$transaction(async (tx) => {
    await tx.workRequest.update({
      where: { id: conv.workRequestId },
      data: { status: nextStatus },
    });

    return tx.conversation.update({
      where: { id: conv.id },
      data: {
        status: nextStatus,
        lastMessageAt: new Date(),
      },
    });
  });

  const eventPayload = {
    conversationId: conv.id,
    status: nextStatus,
  };

  emitToConversation(conv.id, "request:updated", eventPayload);
  emitToUser("creator", conv.creatorId, "request:updated", eventPayload);
  emitToUser("business", conv.businessId, "request:updated", eventPayload);

  return { status: "ok" as const, conversation: updated };
}

export async function sendChatMessage(
  userId: string,
  role: UserRole,
  conversationId: string,
  input: SendMessageInput
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      businessId: true,
      creatorId: true,
      status: true,
    },
  });

  if (!conv) return { status: "not_found" as const };
  if (!isParticipant(conv, userId, role)) return { status: "forbidden" as const };
  if (conv.status !== "ACCEPTED") {
    return {
      status: "bad_request" as const,
      error:
        conv.status === "PENDING"
          ? "Chat unlocks once the business accepts the work request."
          : "This work request was declined.",
    };
  }

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        conversationId,
        senderRole: role,
        senderId: userId,
        content: input.content,
        attachmentUrl: input.attachmentUrl || null,
        attachmentType: input.attachmentType || null,
      },
    });

    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: created.createdAt },
    });

    return created;
  });

  emitToConversation(conversationId, "message:new", message);

  const counterpartRole: UserRole = role === "business" ? "creator" : "business";
  const counterpartId = role === "business" ? conv.creatorId : conv.businessId;
  emitToUser(counterpartRole, counterpartId, "message:new", message);

  return { status: "ok" as const, message };
}

export async function markConversationRead(
  userId: string,
  role: UserRole,
  conversationId: string
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, businessId: true, creatorId: true },
  });

  if (!conv) return { status: "not_found" as const };
  if (!isParticipant(conv, userId, role)) return { status: "forbidden" as const };

  const readAt = new Date();
  const updated = await prisma.message.updateMany({
    where: {
      conversationId,
      senderId: { not: userId },
      readAt: null,
    },
    data: { readAt },
  });

  if (updated.count > 0) {
    emitToConversation(conversationId, "messages:read", {
      conversationId,
      readerId: userId,
      readAt: readAt.toISOString(),
    });
  }

  return { status: "ok" as const, count: updated.count };
}

export async function getCreatorPublicShowcase(creatorId: string) {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      id: true,
      fullName: true,
      displayName: true,
      headline: true,
      about: true,
      country: true,
      state: true,
      city: true,
      instagramOrPortfolio: true,
      createsContent: true,
      createsContentOther: true,
      skills: true,
      startingPrice: true,
      profilePhotoUrl: true,
      portfolioLink: true,
      websiteUrl: true,
      linkedinUrl: true,
      languages: true,
      experienceLevel: true,
      availability: true,
      status: true,
      portfolioItems: {
        where: { isPublic: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!creator) return null;
  const ratingStats = await getCreatorRatingStats(creator.id);

  return {
    ...creator,
    ratingStats,
  };
}
