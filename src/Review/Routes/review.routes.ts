import { Router } from "express";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  createProjectReviewController,
  discoverProfessionalsController,
  getCreatorReviewsController,
  getMyWorkInvitesController,
  inviteCreatorController,
} from "../Controller/review.controller.js";
import {
  createProjectReviewSchema,
  inviteCreatorSchema,
} from "../Validator/review.validator.js";

export const reviewRouter = Router();
reviewRouter.post(
  "/projects/:projectId",
  requireAuth,
  validate(createProjectReviewSchema),
  createProjectReviewController
);
reviewRouter.get("/creators/:creatorId", requireAuth, getCreatorReviewsController);

export const professionalsRouter = Router();
professionalsRouter.get(
  "/",
  requireAuth,
  requireRole("business"),
  discoverProfessionalsController
);
professionalsRouter.post(
  "/invite",
  requireAuth,
  requireRole("business"),
  validate(inviteCreatorSchema),
  inviteCreatorController
);
professionalsRouter.get(
  "/my-invites",
  requireAuth,
  requireRole("creator"),
  getMyWorkInvitesController
);
