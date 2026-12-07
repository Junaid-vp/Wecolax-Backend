import { z } from "zod";

export const respondRequestSchema = z.object({
  action: z.enum(["ACCEPT", "REJECT"]),
});

export const sendMessageSchema = z
  .object({
    content: z.string().trim().max(4000, "Message is too long").optional().default(""),
    attachmentUrl: z
      .string()
      .trim()
      .url("Invalid attachment URL")
      .optional()
      .or(z.literal("")),
    attachmentType: z.string().trim().max(50).optional().default(""),
  })
  .refine((data) => Boolean(data.content.trim() || data.attachmentUrl), {
    message: "Message cannot be empty.",
    path: ["content"],
  });

export type RespondRequestInput = z.infer<typeof respondRequestSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
