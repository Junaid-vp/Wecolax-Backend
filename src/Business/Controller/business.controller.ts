import type { Request, Response } from "express";
import { verifyOtp } from "../../Shared/Services/otp.service.js";
import { setAuthCookie } from "../../Auth/Controller/auth.controller.js";
import { signAuthToken } from "../../Auth/Services/auth.service.js";
import {
  createBusinessRegistration,
  getBusinessProfile,
  updateBusinessProfile,
} from "../Services/business.service.js";
import type {
  BusinessRegistrationInput,
  UpdateBusinessProfileInput,
} from "../Validator/business.validator.js";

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

export async function getBusinessProfileController(req: Request, res: Response) {
  const profile = await getBusinessProfile(req.auth!.sub);
  if (!profile) {
    return res.status(404).json({
      success: false,
      error: "Business profile not found.",
    });
  }

  return res.status(200).json({
    success: true,
    data: profile,
  });
}

export async function updateBusinessProfileController(req: Request, res: Response) {
  const payload = req.body as UpdateBusinessProfileInput;
  const profile = await updateBusinessProfile(req.auth!.sub, payload);

  return res.status(200).json({
    success: true,
    message: "Business profile updated.",
    data: profile,
  });
}
