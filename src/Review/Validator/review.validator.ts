import { z } from "zod";

const starRating = z.coerce.number().int().min(1, "Minimum 1 star").max(5, "Maximum 5 stars");

export const createProjectReviewSchema = z.object({
  rating: starRating,
  qualityRating: starRating.optional(),
  communicationRating: starRating.optional(),
  timelinessRating: starRating.optional(),
  comment: z
    .string()
    .trim()
    .min(5, "Please share a brief review (at least 5 characters)")
    .max(1500, "Review comment cannot exceed 1500 characters"),
});

export const inviteCreatorSchema = z.object({
  requirementId: z.string().trim().min(1, "Requirement is required"),
  creatorId: z.string().trim().min(1, "Creator is required"),
  message: z
    .string()
    .trim()
    .min(5, "Please write a brief invitation message")
    .max(800, "Invitation message cannot exceed 800 characters"),
});

export type CreateProjectReviewInput = z.infer<typeof createProjectReviewSchema>;
export type InviteCreatorInput = z.infer<typeof inviteCreatorSchema>;
