import { Router } from "express";
import {
  createRequirementController,
  discoverRequirementsController,
  listMyRequirementsController,
  submitWorkRequestController,
  updateRequirementController,
} from "../Controller/requirement.controller.js";
import { registrationLimiter } from "../../Shared/Middleware/rateLimit.js";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  createRequirementSchema,
  createWorkRequestSchema,
  updateRequirementSchema,
} from "../Validator/requirement.validator.js";

const router = Router();

// Business routes
router.post(
  "/",
  requireAuth,
  requireRole("business"),
  validate(createRequirementSchema),
  createRequirementController
);

router.get(
  "/mine",
  requireAuth,
  requireRole("business"),
  listMyRequirementsController
);

router.patch(
  "/:id",
  requireAuth,
  requireRole("business"),
  validate(updateRequirementSchema),
  updateRequirementController
);

// Creator discovery & request routes
router.get(
  "/discover",
  requireAuth,
  requireRole("creator"),
  discoverRequirementsController
);

router.post(
  "/:id/request",
  registrationLimiter,
  requireAuth,
  requireRole("creator"),
  validate(createWorkRequestSchema),
  submitWorkRequestController
);

export default router;
