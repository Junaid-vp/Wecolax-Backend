import { prisma } from "../../Shared/Lib/prisma.js";
import { emitToUser } from "../../Chat/Socket/socketHandler.js";
import { isPrismaUniqueViolation } from "../../Shared/Utils/registration.js";
import type {
  CreateRequirementInput,
  CreateWorkRequestInput,
  UpdateRequirementInput,
} from "../Validator/requirement.validator.js";

function parseDeadline(value?: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function createRequirement(
  businessId: string,
  input: CreateRequirementInput
) {
  return prisma.requirement.create({
    data: {
      businessId,
      title: input.title,
      description: input.description,
      category: input.category,
      skills: input.skills,
      deliverables: input.deliverables,
      budget: input.budget,
      budgetType: input.budgetType,
      maxRevisions: input.maxRevisions,
      deadline: parseDeadline(input.deadline),
      experienceLevel: input.experienceLevel || null,
      status: input.status,
    },
    include: {
      _count: { select: { workRequests: true } },
    },
  });
}

export async function listBusinessRequirements(businessId: string) {
  return prisma.requirement.findMany({
    where: { businessId },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { workRequests: true } },
    },
  });
}

export async function updateBusinessRequirement(
  businessId: string,
  requirementId: string,
  input: UpdateRequirementInput
) {
  const existing = await prisma.requirement.findUnique({
    where: { id: requirementId },
    select: { id: true, businessId: true },
  });

  if (!existing) return { status: "not_found" as const };
  if (existing.businessId !== businessId) return { status: "forbidden" as const };

  const activeAgreement = await prisma.agreement.findFirst({
    where: {
      requirementId,
      status: { in: ["PAYMENT_SECURED", "ACTIVE", "COMPLETED", "DISPUTED"] },
    },
    select: { id: true, status: true },
  });
  if (activeAgreement) {
    return {
      status: "conflict" as const,
      error:
        "Cannot edit this requirement because an agreement is already funded or active.",
    };
  }

  const updated = await prisma.requirement.update({
    where: { id: requirementId },
    data: {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.category !== undefined && { category: input.category }),
      ...(input.skills !== undefined && { skills: input.skills }),
      ...(input.deliverables !== undefined && { deliverables: input.deliverables }),
      ...(input.budget !== undefined && { budget: input.budget }),
      ...(input.budgetType !== undefined && { budgetType: input.budgetType }),
      ...(input.maxRevisions !== undefined && { maxRevisions: input.maxRevisions }),
      ...(input.deadline !== undefined && { deadline: parseDeadline(input.deadline) }),
      ...(input.experienceLevel !== undefined && {
        experienceLevel: input.experienceLevel || null,
      }),
      ...(input.status !== undefined && { status: input.status }),
    },
    include: {
      _count: { select: { workRequests: true } },
    },
  });

  return { status: "ok" as const, requirement: updated };
}

export async function discoverRequirements(
  creatorId: string,
  filters: { q?: string; category?: string; experienceLevel?: string }
) {
  const q = filters.q?.trim();
  const category = filters.category?.trim();
  const exp = filters.experienceLevel?.trim();

  const items = await prisma.requirement.findMany({
    where: {
      status: "OPEN",
      ...(category && category !== "ALL" ? { category } : {}),
      ...(exp && ["BEGINNER", "INTERMEDIATE", "PROFESSIONAL"].includes(exp)
        ? { experienceLevel: exp as "BEGINNER" | "INTERMEDIATE" | "PROFESSIONAL" }
        : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { deliverables: { contains: q, mode: "insensitive" } },
              { skills: { has: q } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    include: {
      business: {
        select: {
          id: true,
          businessName: true,
          logoUrl: true,
          tagline: true,
          city: true,
          country: true,
          status: true,
        },
      },
      workRequests: {
        where: { creatorId },
        select: {
          id: true,
          status: true,
          conversation: { select: { id: true } },
        },
      },
      workInvites: {
        where: { creatorId },
        select: {
          id: true,
          message: true,
          createdAt: true,
        },
      },
      _count: { select: { workRequests: true } },
    },
  });

  return items.map((req) => {
    const mine = req.workRequests[0] || null;
    const invite = req.workInvites[0] || null;
    return {
      id: req.id,
      createdAt: req.createdAt,
      title: req.title,
      description: req.description,
      category: req.category,
      skills: req.skills,
      deliverables: req.deliverables,
      budget: req.budget,
      budgetType: req.budgetType,
      maxRevisions: req.maxRevisions,
      deadline: req.deadline,
      experienceLevel: req.experienceLevel,
      status: req.status,
      business: req.business,
      requestCount: req._count.workRequests,
      myInvite: invite
        ? {
            id: invite.id,
            message: invite.message,
            createdAt: invite.createdAt,
          }
        : null,
      myRequest: mine
        ? {
            id: mine.id,
            status: mine.status,
            conversationId: mine.conversation?.id ?? null,
          }
        : null,
    };
  });
}

export async function submitWorkRequest(
  creatorId: string,
  creatorEmail: string,
  requirementId: string,
  input: CreateWorkRequestInput
) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const requirement = await tx.requirement.findUnique({
        where: { id: requirementId },
        include: {
          business: {
            select: { id: true, email: true, businessName: true },
          },
        },
      });

      if (!requirement) {
        return { status: "not_found" as const };
      }

      if (requirement.status !== "OPEN") {
        return {
          status: "bad_request" as const,
          error: "This work requirement is no longer accepting requests.",
        };
      }

      if (requirement.business.email.toLowerCase() === creatorEmail.toLowerCase()) {
        return {
          status: "bad_request" as const,
          error: "You cannot request your own business requirement.",
        };
      }

      const existing = await tx.workRequest.findUnique({
        where: {
          requirementId_creatorId: { requirementId, creatorId },
        },
        include: { conversation: { select: { id: true } } },
      });

      if (existing) {
        return {
          status: "conflict" as const,
          conversationId: existing.conversation?.id ?? null,
        };
      }

      const workRequest = await tx.workRequest.create({
        data: {
          requirementId,
          creatorId,
          proposalMessage: input.proposalMessage,
          proposedPrice: input.proposedPrice,
          deliveryTimeline: input.deliveryTimeline,
          revisionsIncluded: requirement.maxRevisions,
          status: "PENDING",
        },
      });

      const conversation = await tx.conversation.create({
        data: {
          requirementId,
          workRequestId: workRequest.id,
          businessId: requirement.businessId,
          creatorId,
          status: "PENDING",
        },
      });

      return {
        status: "ok" as const,
        businessId: requirement.businessId,
        workRequest,
        conversation,
      };
    });

    if (result.status === "ok") {
      emitToUser("business", result.businessId, "request:new", {
        conversationId: result.conversation.id,
        requirementId,
        workRequestId: result.workRequest.id,
      });
    }

    return result;
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return { status: "conflict" as const, conversationId: null };
    }
    throw err;
  }
}
