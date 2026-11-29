import type { CookieOptions, Request, Response } from "express";
import { env } from "../../Shared/Config/env.js";
import { AUTH_COOKIE_NAME } from "../../Shared/Middleware/requireAuth.js";
import {
  getAuthenticatedUser,
  requestLoginOtp,
  verifyLoginOtpAndSign,
} from "../Services/auth.service.js";
import type {
  SendLoginOtpInput,
  VerifyLoginOtpInput,
} from "../Validator/auth.validator.js";

const isProduction = env.NODE_ENV === "production";

const authCookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: isProduction ? "none" : "lax",
  secure: isProduction,
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
};

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions);
}

export async function sendLoginOtpController(req: Request, res: Response) {
  const { email } = req.body as SendLoginOtpInput;
  const result = await requestLoginOtp(email);

  if (!result.success) {
    return res.status(result.status).json({
      success: false,
      error: result.error,
    });
  }

  return res.status(200).json({
    success: true,
    message: "Login code sent to your email.",
    availableRoles: result.availableRoles,
  });
}

export async function verifyLoginOtpController(req: Request, res: Response) {
  const { email, otpCode, role } = req.body as VerifyLoginOtpInput;
  const result = await verifyLoginOtpAndSign(email, otpCode, role);

  if (!result.success) {
    return res.status(result.status).json({
      success: false,
      error: result.error,
    });
  }

  setAuthCookie(res, result.token);

  return res.status(200).json({
    success: true,
    user: result.user,
  });
}

export async function getMeController(req: Request, res: Response) {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized.",
    });
  }

  const user = await getAuthenticatedUser(req.auth.sub, req.auth.role);
  if (!user) {
    return res.status(401).json({
      success: false,
      error: "Account not found.",
    });
  }

  return res.status(200).json({
    success: true,
    user,
  });
}

export async function logoutController(_req: Request, res: Response) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isProduction ? "none" : "lax",
    secure: isProduction,
    path: "/",
  });

  return res.status(200).json({
    success: true,
    message: "Logged out successfully.",
  });
}
