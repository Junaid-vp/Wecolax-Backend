import type { Request, Response } from "express";
import {
  getConversationMessages,
  getCreatorPublicShowcase,
  listUserConversations,
  markConversationRead,
  respondToWorkRequest,
  sendChatMessage,
} from "../Services/chat.service.js";
import type {
  RespondRequestInput,
  SendMessageInput,
} from "../Validator/chat.validator.js";

export async function listConversationsController(req: Request, res: Response) {
  const data = await listUserConversations(req.auth!.sub, req.auth!.role);
  return res.status(200).json({ success: true, data });
}

export async function getConversationMessagesController(
  req: Request,
  res: Response
) {
  const conversationId = String(req.params.id);
  const result = await getConversationMessages(
    req.auth!.sub,
    req.auth!.role,
    conversationId
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }

  return res.status(200).json({
    success: true,
    data: result.conversation,
  });
}

export async function respondToWorkRequestController(
  req: Request,
  res: Response
) {
  const conversationId = String(req.params.id);
  const { action } = req.body as RespondRequestInput;
  const result = await respondToWorkRequest(
    req.auth!.sub,
    conversationId,
    action
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }

  return res.status(200).json({
    success: true,
    message:
      action === "ACCEPT"
        ? "Request accepted. You can now chat."
        : "Request declined.",
    data: result.conversation,
  });
}

export async function sendMessageController(req: Request, res: Response) {
  const conversationId = String(req.params.id);
  const payload = req.body as SendMessageInput;
  const result = await sendChatMessage(
    req.auth!.sub,
    req.auth!.role,
    conversationId,
    payload
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }
  if (result.status === "bad_request") {
    return res.status(400).json({ success: false, error: result.error });
  }

  return res.status(201).json({
    success: true,
    data: result.message,
  });
}

export async function markReadController(req: Request, res: Response) {
  const conversationId = String(req.params.id);
  const result = await markConversationRead(
    req.auth!.sub,
    req.auth!.role,
    conversationId
  );

  if (result.status === "not_found") {
    return res.status(404).json({ success: false, error: "Conversation not found." });
  }
  if (result.status === "forbidden") {
    return res.status(403).json({ success: false, error: "Forbidden." });
  }

  return res.status(200).json({ success: true, count: result.count });
}

export async function getCreatorPublicShowcaseController(
  req: Request,
  res: Response
) {
  const creatorId = String(req.params.creatorId);
  const creator = await getCreatorPublicShowcase(creatorId);

  if (!creator) {
    return res.status(404).json({ success: false, error: "Creator not found." });
  }

  return res.status(200).json({ success: true, data: creator });
}
