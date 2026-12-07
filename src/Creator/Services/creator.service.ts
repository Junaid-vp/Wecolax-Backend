import { prisma } from "../../Shared/Lib/prisma.js";
import { sendCreatorConfirmationEmail } from "../../Shared/Services/email.service.js";
import { appendToCreatorSheet } from "../../Shared/Services/googleSheets.service.js";
import { logger } from "../../Shared/Utils/logger.js";
import { getCreatorProfileCompletion } from "../../Shared/Utils/profileCompletion.js";
import {
  dispatchBackgroundTasks,
  duplicateEmailError,
  isPrismaUniqueViolation,
  type RegistrationResult,
} from "../../Shared/Utils/registration.js";
import type {
  CreatePortfolioItemInput,
  CreatorRegistrationInput,
  UpdateCreatorProfileInput,
  UpdatePortfolioItemInput,
} from "../Validator/creator.validator.js";

export async function createCreatorRegistration(
  input: CreatorRegistrationInput
): Promise<RegistrationResult> {
  try {
    const creator = await prisma.creator.create({
      data: {
        fullName: input.fullName,
        country: input.country,
        state: input.state,
        city: input.city,
        instagramOrPortfolio: input.instagramOrPortfolio,
        createsContent: input.createsContent,
        createsContentOther: input.createsContentOther || null,
        startingPrice: input.startingPrice,
        whatsapp: input.whatsapp,
        email: input.email,
        profilePhotoUrl: input.profilePhotoUrl || null,
        portfolioLink: input.portfolioLink || null,
        languages: input.languages || [],
        experienceLevel: input.experienceLevel || null,
        feedback: input.feedback || null,
      },
    });

    dispatchBackgroundTasks("creator-registration", [
      {
        name: "confirmation-email",
        run: () => sendCreatorConfirmationEmail(input.email, input.fullName),
      },
      {
        name: "google-sheets",
        run: () => appendToCreatorSheet(input),
      },
    ]);

    return {
      success: true,
      id: creator.id,
      user: {
        id: creator.id,
        email: creator.email,
        role: "creator",
        name: creator.fullName,
        status: creator.status,
        avatarUrl: creator.profilePhotoUrl,
        city: creator.city,
        country: creator.country,
      },
    };
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return duplicateEmailError();
    }

    logger.error({ err }, "Creator registration failed");
    return {
      success: false,
      error: "Something went wrong. Please try again.",
    };
  }
}

export async function getCreatorProfile(creatorId: string) {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    include: {
      portfolioItems: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!creator) return null;

  return {
    ...creator,
    ...getCreatorProfileCompletion(creator, creator.portfolioItems.length),
  };
}

export async function updateCreatorProfile(
  creatorId: string,
  input: UpdateCreatorProfileInput
) {
  const updated = await prisma.creator.update({
    where: { id: creatorId },
    data: {
      fullName: input.fullName,
      displayName: input.displayName || null,
      headline: input.headline || null,
      about: input.about || null,
      country: input.country,
      state: input.state,
      city: input.city,
      instagramOrPortfolio: input.instagramOrPortfolio,
      createsContent: input.createsContent,
      createsContentOther: input.createsContentOther || null,
      skills: input.skills,
      startingPrice: input.startingPrice,
      whatsapp: input.whatsapp,
      profilePhotoUrl: input.profilePhotoUrl || null,
      portfolioLink: input.portfolioLink || null,
      websiteUrl: input.websiteUrl || null,
      linkedinUrl: input.linkedinUrl || null,
      languages: input.languages,
      experienceLevel: input.experienceLevel || null,
      availability: input.availability,
    },
    include: {
      portfolioItems: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  return {
    ...updated,
    ...getCreatorProfileCompletion(updated, updated.portfolioItems.length),
  };
}

export async function createPortfolioItem(
  creatorId: string,
  input: CreatePortfolioItemInput
) {
  return prisma.portfolioItem.create({
    data: {
      creatorId,
      title: input.title,
      description: input.description || null,
      category: input.category,
      imageUrl: input.imageUrl || null,
      projectUrl: input.projectUrl || null,
      isPublic: input.isPublic,
    },
  });
}

export async function updatePortfolioItem(
  creatorId: string,
  itemId: string,
  input: UpdatePortfolioItemInput
) {
  const existing = await prisma.portfolioItem.findUnique({
    where: { id: itemId },
    select: { id: true, creatorId: true },
  });

  if (!existing) {
    return { status: "not_found" as const };
  }
  if (existing.creatorId !== creatorId) {
    return { status: "forbidden" as const };
  }

  const item = await prisma.portfolioItem.update({
    where: { id: itemId },
    data: {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.description !== undefined && { description: input.description || null }),
      ...(input.category !== undefined && { category: input.category }),
      ...(input.imageUrl !== undefined && { imageUrl: input.imageUrl || null }),
      ...(input.projectUrl !== undefined && { projectUrl: input.projectUrl || null }),
      ...(input.isPublic !== undefined && { isPublic: input.isPublic }),
    },
  });

  return { status: "ok" as const, item };
}

export async function deletePortfolioItem(creatorId: string, itemId: string) {
  const existing = await prisma.portfolioItem.findUnique({
    where: { id: itemId },
    select: { id: true, creatorId: true },
  });

  if (!existing) {
    return { status: "not_found" as const };
  }
  if (existing.creatorId !== creatorId) {
    return { status: "forbidden" as const };
  }

  await prisma.portfolioItem.delete({
    where: { id: itemId },
  });

  return { status: "ok" as const };
}
