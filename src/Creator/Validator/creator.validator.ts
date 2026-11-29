import { z } from "zod";
import { emailSchema, otpCodeSchema, phoneSchema } from "../../Shared/Validators/otp.validator.js";

export const creatorRegistrationSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, "Full name is required")
      .max(200, "Name is too long"),
    country: z.string().min(1, "Country is required"),
    state: z.string().min(1, "State is required"),
    city: z.string().trim().min(1, "City is required").max(100, "City name is too long"),
    instagramOrPortfolio: z.string().trim().min(1, "Instagram or portfolio link is required"),
    createsContent: z.array(z.string()).min(1, "Select at least one content type"),
    createsContentOther: z.string().optional().default(""),
    startingPrice: z.string().optional().default(""),
    whatsapp: z.union([phoneSchema, z.literal("")]).optional().default(""),
    email: emailSchema,
    profilePhotoUrl: z.string().url().optional().or(z.literal("")),
    portfolioLink: z.string().optional().default(""),
    languages: z.array(z.string()).optional().default([]),
    experienceLevel: z
      .union([z.enum(["BEGINNER", "INTERMEDIATE", "PROFESSIONAL"]), z.literal("")])
      .optional(),
    feedback: z.string().max(1000, "Feedback is too long").optional().default(""),
    otpCode: otpCodeSchema,
  })
  .refine(
    (data) => !(data.createsContent.includes("Other") && !data.createsContentOther?.trim()),
    {
      message: "Please specify the content type",
      path: ["createsContentOther"],
    }
  );

export type CreatorRegistrationInput = z.infer<typeof creatorRegistrationSchema>;
