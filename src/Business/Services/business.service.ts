import { prisma } from "../../Shared/Lib/prisma.js";
import { sendBusinessConfirmationEmail } from "../../Shared/Services/email.service.js";
import { appendToBusinessSheet } from "../../Shared/Services/googleSheets.service.js";
import { logger } from "../../Shared/Utils/logger.js";
import {
  dispatchBackgroundTasks,
  duplicateEmailError,
  isPrismaUniqueViolation,
  type RegistrationResult,
} from "../../Shared/Utils/registration.js";
import type { BusinessRegistrationInput } from "../Validator/business.validator.js";

export async function createBusinessRegistration(
  input: BusinessRegistrationInput
): Promise<RegistrationResult> {
  try {
    const business = await prisma.business.create({
      data: {
        businessName: input.businessName,
        category: input.category,
        categoryOther: input.categoryOther || null,
        country: input.country,
        state: input.state,
        city: input.city,
        instagramOrWebsite: input.instagramOrWebsite,
        contentNeeded: input.contentNeeded,
        contentNeededOther: input.contentNeededOther || null,
        whatsapp: input.whatsapp,
        email: input.email,
        logoUrl: input.logoUrl || null,
        monthlyBudget: input.monthlyBudget || null,
        frequency: input.frequency || null,
        feedback: input.feedback || null,
      },
    });

    dispatchBackgroundTasks("business-registration", [
      {
        name: "confirmation-email",
        run: () => sendBusinessConfirmationEmail(input.email, input.businessName),
      },
      {
        name: "google-sheets",
        run: () => appendToBusinessSheet(input),
      },
    ]);

    return {
      success: true,
      id: business.id,
      user: {
        id: business.id,
        email: business.email,
        role: "business",
        name: business.businessName,
        status: business.status,
        avatarUrl: business.logoUrl,
        city: business.city,
        country: business.country,
      },
    };
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return duplicateEmailError();
    }

    logger.error({ err }, "Business registration failed");
    return {
      success: false,
      error: "Something went wrong. Please try again.",
    };
  }
}
