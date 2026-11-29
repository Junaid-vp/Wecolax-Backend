import { Router } from "express";
import { sendOtpController } from "../Controllers/otp.controller.js";
import { otpLimiter } from "../Middleware/rateLimit.js";
import { validate } from "../Middleware/validate.js";
import { sendOtpSchema } from "../Validators/otp.validator.js";

const router = Router();

router.post("/send", otpLimiter, validate(sendOtpSchema), sendOtpController);

export default router;
