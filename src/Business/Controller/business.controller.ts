import type { Request, Response } from "express";
import { verifyOtp } from "../../Shared/Services/otp.service.js";
import { createBusinessRegistration } from "../Services/business.service.js";
import type { BusinessRegistrationInput } from "../Validator/business.validator.js";

export async function registerBusinessController(req: Request, res: Response) {
  const payload = req.body as BusinessRegistrationInput;

  const isValidOtp = await verifyOtp(payload.email, payload.otpCode);
  if (!isValidOtp) {
    return res.status(400).json({
      success: false,
      error: "Invalid or expired OTP.",
    });
  }

  const result = await createBusinessRegistration(payload);
  return res.status(result.success ? 201 : 400).json(result);
}
