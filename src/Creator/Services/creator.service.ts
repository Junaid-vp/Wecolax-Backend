import { prisma } from "../../Shared/Lib/prisma.js";
import { sendCreatorConfirmationEmail } from "../../Shared/Services/email.service.js";
import { appendToCreatorSheet } from "../../Shared/Services/googleSheets.service.js";
import { logger } from "../../Shared/Utils/logger.js";
import {
  dispatchBackgroundTasks,
  duplicateEmailError,
  isPrismaUniqueViolation,
  type RegistrationResult,
} from "../../Shared/Utils/registration.js";
import type { CreatorRegistrationInput } from "../Validator/creator.validator.js";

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
