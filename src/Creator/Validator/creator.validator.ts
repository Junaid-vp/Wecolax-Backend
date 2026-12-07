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

export const updateCreatorProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, "Full name is required")
      .max(200, "Name is too long"),
    displayName: z.string().trim().max(120, "Display name is too long").optional().default(""),
    headline: z.string().trim().max(180, "Headline is too long").optional().default(""),
    about: z.string().trim().max(2500, "About section is too long").optional().default(""),
    country: z.string().trim().min(1, "Country is required"),
    state: z.string().trim().min(1, "State is required"),
    city: z.string().trim().min(1, "City is required").max(100, "City name is too long"),
    instagramOrPortfolio: z.string().trim().max(300).optional().default(""),
    createsContent: z.array(z.string()).min(1, "Select at least one content type"),
    createsContentOther: z.string().trim().max(100).optional().default(""),
    skills: z.array(z.string().trim().min(1).max(50)).max(25).optional().default([]),
    startingPrice: z.string().trim().max(100).optional().default(""),
    whatsapp: z.union([phoneSchema, z.literal("")]).optional().default(""),
    profilePhotoUrl: z.string().url("Please enter a valid image URL").optional().or(z.literal("")),
    portfolioLink: z.string().trim().url("Please enter a valid portfolio URL").optional().or(z.literal("")),
    websiteUrl: z.string().trim().url("Please enter a valid website URL").optional().or(z.literal("")),
    linkedinUrl: z.string().trim().url("Please enter a valid LinkedIn URL").optional().or(z.literal("")),
    languages: z.array(z.string().trim().min(1).max(50)).max(15).optional().default([]),
    experienceLevel: z
      .union([z.enum(["BEGINNER", "INTERMEDIATE", "PROFESSIONAL"]), z.literal("")])
      .optional(),
    availability: z.enum(["AVAILABLE", "BUSY", "OPEN_TO_OFFERS"]).optional().default("AVAILABLE"),
  })
  .refine(
    (data) => !(data.createsContent.includes("Other") && !data.createsContentOther?.trim()),
    {
      message: "Please specify the content type",
      path: ["createsContentOther"],
    }
  );

export const createPortfolioItemSchema = z.object({
  title: z.string().trim().min(1, "Project title is required").max(160, "Title is too long"),
  description: z.string().trim().max(1000, "Description is too long").optional().default(""),
  category: z.string().trim().min(1, "Category is required").max(80),
  imageUrl: z.string().url("Please enter a valid image URL").optional().or(z.literal("")),
  projectUrl: z.string().trim().url("Please enter a valid project URL").optional().or(z.literal("")),
  isPublic: z.boolean().optional().default(true),
});

export const updatePortfolioItemSchema = createPortfolioItemSchema.partial();

export type UpdateCreatorProfileInput = z.infer<typeof updateCreatorProfileSchema>;
export type CreatePortfolioItemInput = z.infer<typeof createPortfolioItemSchema>;
export type UpdatePortfolioItemInput = z.infer<typeof updatePortfolioItemSchema>;
