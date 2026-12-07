import type { Request, Response } from "express";
import { verifyOtp } from "../../Shared/Services/otp.service.js";
import { setAuthCookie } from "../../Auth/Controller/auth.controller.js";
import { signAuthToken } from "../../Auth/Services/auth.service.js";
import {
  createCreatorRegistration,
  createPortfolioItem,
  deletePortfolioItem,
  getCreatorProfile,
  updateCreatorProfile,
  updatePortfolioItem,
} from "../Services/creator.service.js";
import type {
  CreatePortfolioItemInput,
  CreatorRegistrationInput,
  UpdateCreatorProfileInput,
  UpdatePortfolioItemInput,
} from "../Validator/creator.validator.js";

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
  if (!result.success) {
    return res.status(400).json(result);
  }

  const token = signAuthToken({
    id: result.user.id,
    email: result.user.email,
    role: "creator",
  });
  setAuthCookie(res, token);

  return res.status(201).json(result);
}

export async function getCreatorProfileController(req: Request, res: Response) {
  const profile = await getCreatorProfile(req.auth!.sub);
  if (!profile) {
    return res.status(404).json({
      success: false,
      error: "Creator profile not found.",
    });
  }

  return res.status(200).json({
    success: true,
    data: profile,
  });
}

export async function updateCreatorProfileController(req: Request, res: Response) {
  const payload = req.body as UpdateCreatorProfileInput;
  const profile = await updateCreatorProfile(req.auth!.sub, payload);

  return res.status(200).json({
    success: true,
    message: "Creator profile updated.",
    data: profile,
  });
}

export async function createPortfolioItemController(req: Request, res: Response) {
  const payload = req.body as CreatePortfolioItemInput;
  const item = await createPortfolioItem(req.auth!.sub, payload);

  return res.status(201).json({
    success: true,
    message: "Portfolio project added.",
    data: item,
  });
}

export async function updatePortfolioItemController(req: Request, res: Response) {
  const itemId = String(req.params.id);
  const payload = req.body as UpdatePortfolioItemInput;
  const result = await updatePortfolioItem(req.auth!.sub, itemId, payload);

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Portfolio project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }

  return res.status(200).json({
    success: true,
    message: "Portfolio project updated.",
    data: result.item,
  });
}

export async function deletePortfolioItemController(req: Request, res: Response) {
  const itemId = String(req.params.id);
  const result = await deletePortfolioItem(req.auth!.sub, itemId);

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Portfolio project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }

  return res.status(200).json({
    success: true,
    message: "Portfolio project deleted.",
  });
}
