import type { Message, MessageType, Prisma } from "@prisma/client";
import { emitToConversation, emitToUser } from "../../Chat/Socket/socketHandler.js";

export interface SystemMessageInput {
  conversationId: string;
  senderRole: "business" | "creator" | "system";
  senderId: string;
  type: MessageType;
  content: string;
  metadata?: Prisma.InputJsonValue;
}

export async function createSystemMessageTx(
  tx: Prisma.TransactionClient,
  input: SystemMessageInput
): Promise<Message> {
  const created = await tx.message.create({
    data: {
      conversationId: input.conversationId,
      senderRole: input.senderRole,
      senderId: input.senderId,
      type: input.type,
      content: input.content,
      metadata: input.metadata ?? undefined,
    },
  });

  await tx.conversation.update({
    where: { id: input.conversationId },
    data: { lastMessageAt: created.createdAt },
  });

  return created;
}

export function broadcastConversationEvent(
  conversationId: string,
  businessId: string,
  creatorId: string,
  event: string,
  payload: unknown
): void {
  emitToConversation(conversationId, event, payload);
  emitToUser("business", businessId, event, payload);
  emitToUser("creator", creatorId, event, payload);
}
