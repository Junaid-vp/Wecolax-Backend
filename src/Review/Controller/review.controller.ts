import type { Request, Response } from "express";
import {
  createProjectReview,
  discoverProfessionals,
  getCreatorRatingStats,
  getCreatorWorkInvites,
  inviteCreatorToRequirement,
} from "../Services/review.service.js";
import type {
  CreateProjectReviewInput,
  InviteCreatorInput,
} from "../Validator/review.validator.js";

export async function createProjectReviewController(req: Request, res: Response) {
  const result = await createProjectReview(
    req.auth!.sub,
    req.auth!.role,
    String(req.params.projectId),
    req.body as CreateProjectReviewInput
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Project not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }

  return res.status(201).json({
    success: true,
    message: "Verified review submitted!",
    data: result.review,
  });
}

export async function getCreatorReviewsController(req: Request, res: Response) {
  const stats = await getCreatorRatingStats(String(req.params.creatorId));
  return res.status(200).json({ success: true, data: stats });
}

export async function discoverProfessionalsController(req: Request, res: Response) {
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const category =
    typeof req.query.category === "string" ? req.query.category : undefined;
  const experienceLevel =
    typeof req.query.experienceLevel === "string"
      ? req.query.experienceLevel
      : undefined;
  const availability =
    typeof req.query.availability === "string"
      ? req.query.availability
      : undefined;

  const creators = await discoverProfessionals(req.auth!.sub, {
    q,
    category,
    experienceLevel,
    availability,
  });

  return res.status(200).json({ success: true, data: creators });
}

export async function inviteCreatorController(req: Request, res: Response) {
  const result = await inviteCreatorToRequirement(
    req.auth!.sub,
    req.body as InviteCreatorInput
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: result.error });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }

  return res.status(201).json({
    success: true,
    message: "Invitation sent to creator!",
    data: result.invite,
  });
}

export async function getMyWorkInvitesController(req: Request, res: Response) {
  const invites = await getCreatorWorkInvites(req.auth!.sub);
  return res.status(200).json({ success: true, data: invites });
}
