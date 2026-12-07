import { z } from "zod";
import { emailSchema, otpCodeSchema, phoneSchema } from "../../Shared/Validators/otp.validator.js";

export const businessRegistrationSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(1, "Business name is required")
      .max(200, "Business name is too long"),
    category: z.array(z.string()).min(1, "Select at least one business category"),
    categoryOther: z.string().optional().default(""),
    country: z.string().min(1, "Country is required"),
    state: z.string().min(1, "State is required"),
    city: z.string().trim().min(1, "City is required").max(100, "City name is too long"),
    instagramOrWebsite: z.string().optional().default(""),
    contentNeeded: z.array(z.string()).optional().default([]),
    contentNeededOther: z.string().optional().default(""),
    whatsapp: phoneSchema,
    email: emailSchema,
    logoUrl: z.string().url().optional().or(z.literal("")),
    monthlyBudget: z.string().optional().default(""),
    frequency: z
      .union([z.enum(["ONE_TIME", "MONTHLY", "REGULARLY"]), z.literal("")])
      .optional(),
    feedback: z.string().max(1000, "Feedback is too long").optional().default(""),
    otpCode: otpCodeSchema,
  })
  .refine(
    (data) => !(data.category.includes("Other") && !data.categoryOther?.trim()),
    {
      message: "Please specify your business category",
      path: ["categoryOther"],
    }
  )
  .refine(
    (data) => !(data.contentNeeded.includes("Other") && !data.contentNeededOther?.trim()),
    {
      message: "Please specify the content type",
      path: ["contentNeededOther"],
    }
  );

export type BusinessRegistrationInput = z.infer<typeof businessRegistrationSchema>;

export const updateBusinessProfileSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(1, "Business name is required")
      .max(200, "Business name is too long"),
    tagline: z.string().trim().max(160, "Tagline is too long").optional().default(""),
    about: z.string().trim().max(2000, "About section is too long").optional().default(""),
    businessType: z.string().trim().max(100, "Business type is too long").optional().default(""),
    contactName: z.string().trim().max(150, "Contact name is too long").optional().default(""),
    category: z.array(z.string()).min(1, "Select at least one business category"),
    categoryOther: z.string().trim().max(100).optional().default(""),
    country: z.string().trim().min(1, "Country is required"),
    state: z.string().trim().min(1, "State is required"),
    city: z.string().trim().min(1, "City is required").max(100, "City name is too long"),
    instagramOrWebsite: z.string().trim().max(300).optional().default(""),
    websiteUrl: z.string().trim().url("Please enter a valid website URL").optional().or(z.literal("")),
    linkedinUrl: z.string().trim().url("Please enter a valid LinkedIn URL").optional().or(z.literal("")),
    contentNeeded: z.array(z.string()).optional().default([]),
    contentNeededOther: z.string().trim().max(100).optional().default(""),
    whatsapp: phoneSchema,
    logoUrl: z.string().url("Please enter a valid logo URL").optional().or(z.literal("")),
    monthlyBudget: z.string().trim().max(100).optional().default(""),
    frequency: z
      .union([z.enum(["ONE_TIME", "MONTHLY", "REGULARLY"]), z.literal("")])
      .optional(),
  })
  .refine(
    (data) => !(data.category.includes("Other") && !data.categoryOther?.trim()),
    {
      message: "Please specify your business category",
      path: ["categoryOther"],
    }
  )
  .refine(
    (data) => !(data.contentNeeded.includes("Other") && !data.contentNeededOther?.trim()),
    {
      message: "Please specify the content type",
      path: ["contentNeededOther"],
    }
  );

export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;
