import { z } from "zod";

export const phoneSchema = z
  .string()
  .min(1, "Phone number is required")
  .regex(/^[+]?[\d\s\-()]{7,20}$/, "Please enter a valid phone number");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Email is required")
  .email("Please enter a valid email address");

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Please enter a valid 6-digit OTP code");

export const sendOtpSchema = z.object({
  email: emailSchema,
  turnstileToken: z.string().min(1, "Please complete the security check."),
});

export type SendOtpInput = z.infer<typeof sendOtpSchema>;
