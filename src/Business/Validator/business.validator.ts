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
