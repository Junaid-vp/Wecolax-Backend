import { Router } from "express";
import { registerBusinessController } from "../Controller/business.controller.js";
import { registrationLimiter } from "../../Shared/Middleware/rateLimit.js";
import { validate } from "../../Shared/Middleware/validate.js";
import { businessRegistrationSchema } from "../Validator/business.validator.js";

const router = Router();

router.post(
  "/register",
  registrationLimiter,
  validate(businessRegistrationSchema),
  registerBusinessController
);

export default router;
