import { Router } from "express";
import {
  getMeController,
  logoutController,
  sendLoginOtpController,
  verifyLoginOtpController,
} from "../Controller/auth.controller.js";
import { authLimiter, otpLimiter } from "../../Shared/Middleware/rateLimit.js";
import { requireAuth } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  sendLoginOtpSchema,
  verifyLoginOtpSchema,
} from "../Validator/auth.validator.js";

const router = Router();

router.post(
  "/send-otp",
  otpLimiter,
  validate(sendLoginOtpSchema),
  sendLoginOtpController
);
router.post(
  "/verify-otp",
  authLimiter,
  validate(verifyLoginOtpSchema),
  verifyLoginOtpController
);
router.get("/me", requireAuth, getMeController);
router.post("/logout", logoutController);

export default router;
