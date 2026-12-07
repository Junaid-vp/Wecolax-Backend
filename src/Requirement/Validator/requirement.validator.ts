import { z } from "zod";

export const createRequirementSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(160),
  description: z.string().trim().min(10, "Please describe what you need").max(4000),
  category: z.string().trim().min(1, "Category is required").max(80),
  skills: z.array(z.string().trim().min(1).max(50)).max(20).optional().default([]),
  deliverables: z.string().trim().min(3, "Deliverables are required").max(2000),
  budget: z.string().trim().min(1, "Budget is required").max(100),
  budgetType: z.enum(["FIXED", "HOURLY", "NEGOTIABLE"]).optional().default("FIXED"),
  maxRevisions: z.coerce.number().int().min(0).max(10).optional().default(2),
  deadline: z.string().trim().optional().or(z.literal("")),
  experienceLevel: z
    .union([z.enum(["BEGINNER", "INTERMEDIATE", "PROFESSIONAL"]), z.literal("")])
    .optional(),
  status: z.enum(["DRAFT", "OPEN"]).optional().default("OPEN"),
});

export const updateRequirementSchema = createRequirementSchema.partial().extend({
  status: z
    .enum(["DRAFT", "OPEN", "PAUSED", "IN_PROGRESS", "COMPLETED", "CLOSED"])
    .optional(),
});

export const createWorkRequestSchema = z.object({
  proposalMessage: z
    .string()
    .trim()
    .min(10, "Please write a brief message explaining how you can help")
    .max(2000),
  proposedPrice: z.string().trim().min(1, "Proposed price is required").max(100),
  deliveryTimeline: z.string().trim().min(1, "Estimated timeline is required").max(100),
});

export type CreateRequirementInput = z.infer<typeof createRequirementSchema>;
export type UpdateRequirementInput = z.infer<typeof updateRequirementSchema>;
export type CreateWorkRequestInput = z.infer<typeof createWorkRequestSchema>;
