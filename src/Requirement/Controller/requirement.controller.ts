import type { Request, Response } from "express";
import {
  createRequirement,
  discoverRequirements,
  listBusinessRequirements,
  submitWorkRequest,
  updateBusinessRequirement,
} from "../Services/requirement.service.js";
import type {
  CreateRequirementInput,
  CreateWorkRequestInput,
  UpdateRequirementInput,
} from "../Validator/requirement.validator.js";

export async function createRequirementController(req: Request, res: Response) {
  const payload = req.body as CreateRequirementInput;
  const requirement = await createRequirement(req.auth!.sub, payload);

  return res.status(201).json({
    success: true,
    message: "Requirement published.",
    data: requirement,
  });
}

export async function listMyRequirementsController(req: Request, res: Response) {
  const requirements = await listBusinessRequirements(req.auth!.sub);
  return res.status(200).json({
    success: true,
    data: requirements,
  });
}

export async function updateRequirementController(req: Request, res: Response) {
  const id = String(req.params.id);
  const payload = req.body as UpdateRequirementInput;
  const result = await updateBusinessRequirement(req.auth!.sub, id, payload);

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Requirement not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "conflict") {
    return res.status(409).json({ success: false, error: result.error });
  }

  return res.status(200).json({
    success: true,
    message: "Requirement updated.",
    data: result.requirement,
  });
}

export async function discoverRequirementsController(req: Request, res: Response) {
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const category = typeof req.query.category === "string" ? req.query.category : undefined;
  const experienceLevel =
    typeof req.query.experienceLevel === "string"
      ? req.query.experienceLevel
      : undefined;

  const requirements = await discoverRequirements(req.auth!.sub, {
    q,
    category,
    experienceLevel,
  });

  return res.status(200).json({
    success: true,
    data: requirements,
  });
}

export async function submitWorkRequestController(req: Request, res: Response) {
  const requirementId = String(req.params.id);
  const payload = req.body as CreateWorkRequestInput;

  const result = await submitWorkRequest(
    req.auth!.sub,
    req.auth!.email,
    requirementId,
    payload
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Requirement not found." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.status === "conflict") {
    return res.status(409).json({
      success: false,
      error: "You have already sent a request for this work.",
      conversationId: result.conversationId,
    });
  }

  return res.status(201).json({
    success: true,
    message: "Work request sent to the business.",
    data: {
      workRequest: result.workRequest,
      conversationId: result.conversation.id,
    },
  });
}
