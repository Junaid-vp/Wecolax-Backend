import { Router } from "express";
import {
  getConversationMessagesController,
  getCreatorPublicShowcaseController,
  listConversationsController,
  markReadController,
  respondToWorkRequestController,
  sendMessageController,
} from "../Controller/chat.controller.js";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  respondRequestSchema,
  sendMessageSchema,
} from "../Validator/chat.validator.js";

const router = Router();

router.get("/conversations", requireAuth, listConversationsController);

router.get(
  "/conversations/:id/messages",
  requireAuth,
  getConversationMessagesController
);

router.post(
  "/conversations/:id/respond",
  requireAuth,
  requireRole("business"),
  validate(respondRequestSchema),
  respondToWorkRequestController
);

router.post(
  "/conversations/:id/messages",
  requireAuth,
  validate(sendMessageSchema),
  sendMessageController
);

router.post("/conversations/:id/read", requireAuth, markReadController);

router.get(
  "/creators/:creatorId/public",
  requireAuth,
  requireRole("business"),
  getCreatorPublicShowcaseController
);

export default router;
