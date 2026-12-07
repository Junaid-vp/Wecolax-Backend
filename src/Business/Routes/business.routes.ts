import { Router } from "express";
import {
  getBusinessProfileController,
  registerBusinessController,
  updateBusinessProfileController,
} from "../Controller/business.controller.js";
import { registrationLimiter } from "../../Shared/Middleware/rateLimit.js";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  businessRegistrationSchema,
  updateBusinessProfileSchema,
} from "../Validator/business.validator.js";

const router = Router();

router.post(
  "/register",
  registrationLimiter,
  validate(businessRegistrationSchema),
  registerBusinessController
);

router.get(
  "/profile",
  requireAuth,
  requireRole("business"),
  getBusinessProfileController
);

router.patch(
  "/profile",
  requireAuth,
  requireRole("business"),
  validate(updateBusinessProfileSchema),
  updateBusinessProfileController
);

export default router;
