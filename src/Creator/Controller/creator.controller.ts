import type { Request, Response } from "express";
import { verifyOtp } from "../../Shared/Services/otp.service.js";
import { createCreatorRegistration } from "../Services/creator.service.js";
import type { CreatorRegistrationInput } from "../Validator/creator.validator.js";

export async function registerCreatorController(req: Request, res: Response) {
  const payload = req.body as CreatorRegistrationInput;

  const isValidOtp = await verifyOtp(payload.email, payload.otpCode);
  if (!isValidOtp) {
    return res.status(400).json({
      success: false,
      error: "Invalid or expired OTP.",
    });
  }

  const result = await createCreatorRegistration(payload);
  return res.status(result.success ? 201 : 400).json(result);
}
