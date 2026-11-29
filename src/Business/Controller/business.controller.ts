import type { Request, Response } from "express";
import { verifyOtp } from "../../Shared/Services/otp.service.js";
import { setAuthCookie } from "../../Auth/Controller/auth.controller.js";
import { signAuthToken } from "../../Auth/Services/auth.service.js";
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
  if (!result.success) {
    return res.status(400).json(result);
  }

  const token = signAuthToken({
    id: result.user.id,
    email: result.user.email,
    role: "business",
  });
  setAuthCookie(res, token);

  return res.status(201).json(result);
}
