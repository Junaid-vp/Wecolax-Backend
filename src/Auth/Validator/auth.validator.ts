import { z } from "zod";
import { emailSchema, otpCodeSchema } from "../../Shared/Validators/otp.validator.js";

export const sendLoginOtpSchema = z.object({
  email: emailSchema,
});

export const verifyLoginOtpSchema = z.object({
  email: emailSchema,
  otpCode: otpCodeSchema,
  role: z.enum(["business", "creator"]).optional(),
});

export type SendLoginOtpInput = z.infer<typeof sendLoginOtpSchema>;
export type VerifyLoginOtpInput = z.infer<typeof verifyLoginOtpSchema>;
