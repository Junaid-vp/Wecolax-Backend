import { emitToUser } from "../../Chat/Socket/socketHandler.js";
import { broadcastConversationEvent } from "../../Project/Utils/systemEvents.js";
import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";
import { isPrismaUniqueViolation } from "../../Shared/Utils/registration.js";
import type {
  CreateProjectReviewInput,
  InviteCreatorInput,
} from "../Validator/review.validator.js";

export interface PublicCreatorReview {
  id: string;
  createdAt: string;
  rating: number;
  qualityRating: number | null;
  communicationRating: number | null;
  timelinessRating: number | null;
  comment: string;
  projectTitle: string;
  reviewerName: string;
  reviewerLogoUrl: string | null;
  reviewerCity: string;
}

export interface CreatorRatingStats {
  averageRating: number | null;
  reviewCount: number;
  reviews: PublicCreatorReview[];
}

export async function createProjectReview(
  userId: string,
  role: UserRole,
  projectId: string,
  input: CreateProjectReviewInput
) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      conversationId: true,
      businessId: true,
      creatorId: true,
      status: true,
    },
  });

  if (!project) return { status: "not_found" as const };
  const isParticipant =
    (role === "business" && project.businessId === userId) ||
    (role === "creator" && project.creatorId === userId);
  if (!isParticipant) return { status: "forbidden" as const };

  if (project.status !== "COMPLETED") {
    return {
      status: "bad_request" as const,
      error: "Verified reviews can only be submitted once the project is completed.",
    };
  }

  const revieweeRole: UserRole = role === "business" ? "creator" : "business";
  const revieweeId = role === "business" ? project.creatorId : project.businessId;

  try {
    const review = await prisma.projectReview.create({
      data: {
        projectId: project.id,
        reviewerRole: role,
        reviewerId: userId,
        revieweeRole,
        revieweeId,
        rating: input.rating,
        qualityRating: input.qualityRating ?? null,
        communicationRating: input.communicationRating ?? null,
        timelinessRating: input.timelinessRating ?? null,
        comment: input.comment,
      },
    });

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

    return { status: "ok" as const, review };
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return {
        status: "conflict" as const,
        error: "You have already submitted a review for this project.",
      };
    }
    throw err;
  }
}

export async function getCreatorRatingStats(
  creatorId: string
): Promise<CreatorRatingStats> {
  const rows = await prisma.projectReview.findMany({
    where: {
      revieweeRole: "creator",
      revieweeId: creatorId,
    },
    orderBy: { createdAt: "desc" },
    take: 25,
    include: {
      project: {
        select: {
          agreement: { select: { title: true } },
          business: {
            select: { businessName: true, logoUrl: true, city: true },
          },
        },
      },
    },
  });

  if (rows.length === 0) {
    return { averageRating: null, reviewCount: 0, reviews: [] };
  }

  const agg = await prisma.projectReview.aggregate({
    where: { revieweeRole: "creator", revieweeId: creatorId },
    _avg: { rating: true },
    _count: { id: true },
  });

  const avg = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : null;

  return {
    averageRating: avg,
    reviewCount: agg._count.id,
    reviews: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      rating: r.rating,
      qualityRating: r.qualityRating,
      communicationRating: r.communicationRating,
      timelinessRating: r.timelinessRating,
      comment: r.comment,
      projectTitle: r.project.agreement.title,
      reviewerName: r.project.business.businessName,
      reviewerLogoUrl: r.project.business.logoUrl,
      reviewerCity: r.project.business.city,
    })),
  };
}

export async function discoverProfessionals(
  businessId: string,
  filters: {
    q?: string;
    category?: string;
    experienceLevel?: string;
    availability?: string;
  }
) {
  const q = filters.q?.trim();
  const category = filters.category?.trim();
  const exp = filters.experienceLevel?.trim();
  const avail = filters.availability?.trim();

  const creators = await prisma.creator.findMany({
    where: {
      status: "approved",
      ...(category && category !== "ALL"
        ? { createsContent: { has: category } }
        : {}),
      ...(exp && ["BEGINNER", "INTERMEDIATE", "PROFESSIONAL"].includes(exp)
        ? { experienceLevel: exp as "BEGINNER" | "INTERMEDIATE" | "PROFESSIONAL" }
        : {}),
      ...(avail && ["AVAILABLE", "BUSY", "OPEN_TO_OFFERS"].includes(avail)
        ? { availability: avail as "AVAILABLE" | "BUSY" | "OPEN_TO_OFFERS" }
        : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { displayName: { contains: q, mode: "insensitive" } },
              { headline: { contains: q, mode: "insensitive" } },
              { about: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
              { skills: { has: q } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      fullName: true,
      displayName: true,
      headline: true,
      about: true,
      city: true,
      state: true,
      country: true,
      createsContent: true,
      skills: true,
      startingPrice: true,
      profilePhotoUrl: true,
      languages: true,
      experienceLevel: true,
      availability: true,
      portfolioItems: {
        where: { isPublic: true },
        orderBy: { createdAt: "desc" },
        take: 4,
      },
      workInvites: {
        where: { businessId },
        select: { requirementId: true },
      },
    },
  });

  const creatorIds = creators.map((c) => c.id);
  const reviewAggs =
    creatorIds.length > 0
      ? await prisma.projectReview.groupBy({
          by: ["revieweeId"],
          where: {
            revieweeRole: "creator",
            revieweeId: { in: creatorIds },
          },
          _avg: { rating: true },
          _count: { id: true },
        })
      : [];

  const aggMap = new Map(
    reviewAggs.map((row) => [
      row.revieweeId,
      {
        averageRating: row._avg.rating
          ? Math.round(row._avg.rating * 10) / 10
          : null,
        reviewCount: row._count.id,
      },
    ])
  );

  return creators.map((c) => {
    const rating = aggMap.get(c.id) ?? { averageRating: null, reviewCount: 0 };
    return {
      id: c.id,
      name: c.displayName || c.fullName,
      fullName: c.fullName,
      displayName: c.displayName,
      headline: c.headline,
      about: c.about,
      city: c.city,
      state: c.state,
      country: c.country,
      createsContent: c.createsContent,
      skills: c.skills,
      startingPrice: c.startingPrice,
      profilePhotoUrl: c.profilePhotoUrl,
      languages: c.languages,
      experienceLevel: c.experienceLevel,
      availability: c.availability,
      portfolioItems: c.portfolioItems,
      averageRating: rating.averageRating,
      reviewCount: rating.reviewCount,
      invitedRequirementIds: c.workInvites.map((inv) => inv.requirementId),
    };
  });
}

export async function inviteCreatorToRequirement(
  businessId: string,
  input: InviteCreatorInput
) {
  const requirement = await prisma.requirement.findUnique({
    where: { id: input.requirementId },
    select: {
      id: true,
      businessId: true,
      title: true,
      status: true,
    },
  });

  if (!requirement) return { status: "not_found" as const, error: "Requirement not found." };
  if (requirement.businessId !== businessId) {
    return { status: "forbidden" as const };
  }
  if (requirement.status !== "OPEN") {
    return {
      status: "bad_request" as const,
      error: "Only OPEN work requirements can send creator invitations.",
    };
  }

  const creator = await prisma.creator.findUnique({
    where: { id: input.creatorId },
    select: { id: true, status: true },
  });
  if (!creator) return { status: "not_found" as const, error: "Creator not found." };
  if (creator.status !== "approved") {
    return {
      status: "bad_request" as const,
      error: "Only approved creators can receive direct work invitations.",
    };
  }

  try {
    const invite = await prisma.workInvite.create({
      data: {
        requirementId: requirement.id,
        businessId,
        creatorId: creator.id,
        message: input.message,
      },
    });

    emitToUser("creator", creator.id, "invite:new", {
      inviteId: invite.id,
      requirementId: requirement.id,
      title: requirement.title,
    });

    return { status: "ok" as const, invite };
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return {
        status: "conflict" as const,
        error: "You have already invited this creator to that requirement.",
      };
    }
    throw err;
  }
}

export async function getCreatorWorkInvites(creatorId: string) {
  const invites = await prisma.workInvite.findMany({
    where: {
      creatorId,
      requirement: {
        status: "OPEN",
        workRequests: {
          none: { creatorId },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    include: {
      business: {
        select: {
          id: true,
          businessName: true,
          logoUrl: true,
          city: true,
          country: true,
        },
      },
      requirement: {
        select: {
          id: true,
          title: true,
          description: true,
          category: true,
          deliverables: true,
          budget: true,
          budgetType: true,
          maxRevisions: true,
          deadline: true,
          status: true,
        },
      },
    },
  });

  return invites.map((inv) => ({
    id: inv.id,
    createdAt: inv.createdAt.toISOString(),
    message: inv.message,
    business: inv.business,
    requirement: inv.requirement,
  }));
}
