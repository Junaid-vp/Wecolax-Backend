import type { Request, Response } from "express";
import { verifyTurnstileToken } from "../Services/turnstile.service.js";
import { generateOtp, storeOtp } from "../Services/otp.service.js";
import { sendOtpEmail } from "../Services/email.service.js";
import type { SendOtpInput } from "../Validators/otp.validator.js";
import { logger } from "../Utils/logger.js";

export async function sendOtpController(req: Request, res: Response) {
  const { email, turnstileToken } = req.body as SendOtpInput;

  const isValidToken = await verifyTurnstileToken(turnstileToken);
  if (!isValidToken) {
    return res.status(400).json({
      success: false,
      error: "Security check failed. Are you a bot?",
    });
  }

  try {
    const otpCode = generateOtp();
    await storeOtp(email, otpCode);

    const emailResult = await sendOtpEmail(email, otpCode);
    if (!emailResult.success) {
      return res.status(500).json({
        success: false,
        error: "Failed to send OTP email. Please try again.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
    });
  } catch (err) {
    logger.error({ err }, "OTP send controller error");
    return res.status(500).json({
      success: false,
      error: "Something went wrong.",
    });
  }
}
