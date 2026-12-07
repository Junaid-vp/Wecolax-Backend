import { Router } from "express";
import {
  createPortfolioItemController,
  deletePortfolioItemController,
  getCreatorProfileController,
  registerCreatorController,
  updateCreatorProfileController,
  updatePortfolioItemController,
} from "../Controller/creator.controller.js";
import { registrationLimiter } from "../../Shared/Middleware/rateLimit.js";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  createPortfolioItemSchema,
  creatorRegistrationSchema,
  updateCreatorProfileSchema,
  updatePortfolioItemSchema,
} from "../Validator/creator.validator.js";

const router = Router();

router.post(
  "/register",
  registrationLimiter,
  validate(creatorRegistrationSchema),
  registerCreatorController
);

router.get(
  "/profile",
  requireAuth,
  requireRole("creator"),
  getCreatorProfileController
);

router.patch(
  "/profile",
  requireAuth,
  requireRole("creator"),
  validate(updateCreatorProfileSchema),
  updateCreatorProfileController
);

router.post(
  "/portfolio",
  requireAuth,
  requireRole("creator"),
  validate(createPortfolioItemSchema),
  createPortfolioItemController
);

router.patch(
  "/portfolio/:id",
  requireAuth,
  requireRole("creator"),
  validate(updatePortfolioItemSchema),
  updatePortfolioItemController
);

router.delete(
  "/portfolio/:id",
  requireAuth,
  requireRole("creator"),
  deletePortfolioItemController
);

export default router;
