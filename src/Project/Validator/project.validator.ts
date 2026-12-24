import { z } from "zod";
import { validateSafeExternalHttpsUrl } from "../Utils/vaultCrypto.js";

export const createAgreementSchema = z.object({
  conversationId: z.string().trim().min(1, "Conversation ID is required"),
  title: z.string().trim().min(3, "Project title must be at least 3 characters").max(160),
  deliverables: z.string().trim().min(5, "Deliverables must be clearly listed").max(3000),
  acceptanceCriteria: z.string().trim().max(2000).optional().default(""),
  agreedAmountInr: z.coerce
    .number()
    .min(100, "Agreed amount must be at least ₹100")
    .max(10000000, "Agreed amount exceeds maximum single-contract limit"),
  deadline: z.string().trim().refine((val) => {
    const parsed = new Date(val);
    return !Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 60 * 60 * 1000;
  }, "Deadline must be a valid future date"),
  revisionsIncluded: z.coerce.number().int().min(0).max(10).default(2),
  acceptedTerms: z.literal(true, {
    error: "You must accept the Business Legal & Protection Terms to proceed",
  }),
});

export const cancelAgreementSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(4, "Please provide a brief cancellation reason")
    .max(500),
});

export const creatorAcceptAgreementSchema = z.object({
  acceptedTerms: z.literal(true, {
    error: "You must accept the Creator Delivery & Protection Terms to start work",
  }),
});

export const createPaymentOrderSchema = z.object({
  agreementId: z.string().trim().min(1, "Agreement ID is required"),
});

export const verifyRazorpayPaymentSchema = z.object({
  agreementId: z.string().trim().min(1, "Agreement ID is required"),
  razorpayOrderId: z.string().trim().min(1, "Razorpay order ID is required"),
  razorpayPaymentId: z.string().trim().min(1, "Razorpay payment ID is required"),
  razorpaySignature: z.string().trim().min(1, "Razorpay signature is required"),
});

export const demoCompletePaymentSchema = z.object({
  agreementId: z.string().trim().min(1, "Agreement ID is required"),
});

const rawLinkItemSchema = z.object({
  label: z.string().trim().min(1, "Link label is required").max(80),
  url: z
    .string()
    .trim()
    .superRefine((val, ctx) => {
      const check = validateSafeExternalHttpsUrl(val);
      if (!check.valid) {
        ctx.addIssue({
          code: "custom",
          message: check.error,
        });
      }
    }),
});

export const submitDeliverableBodySchema = z.object({
  deliveryNote: z
    .string()
    .trim()
    .min(5, "Please add a delivery note describing what is included")
    .max(2000),
  links: z
    .union([
      z.array(rawLinkItemSchema).max(5),
      z.string().transform((val, ctx) => {
        if (!val.trim()) return [];
        try {
          const parsed = JSON.parse(val);
          const arr = z.array(rawLinkItemSchema).max(5).safeParse(parsed);
          if (!arr.success) {
            ctx.addIssue({
              code: "custom",
              message: arr.error.issues[0]?.message ?? "Invalid deliverable links",
            });
            return z.NEVER;
          }
          return arr.data;
        } catch {
          ctx.addIssue({
            code: "custom",
            message: "Deliverable links must be valid JSON",
          });
          return z.NEVER;
        }
      }),
    ])
    .optional()
    .default([]),
});

export const requestRevisionSchema = z.object({
  instructions: z
    .string()
    .trim()
    .min(8, "Please write clear, specific revision instructions tied to the brief")
    .max(3000),
});

export const approveProjectSchema = z.object({
  confirmed: z.literal(true, {
    error: "Please confirm you reviewed the delivery and approve final release",
  }),
  feedback: z.string().trim().max(1000).optional().default(""),
});

export const raiseDisputeSchema = z.object({
  reason: z.string().trim().min(4, "Dispute reason is required").max(120),
  evidenceNotes: z
    .string()
    .trim()
    .min(12, "Please describe the issue and reference specific chat or deliverable details")
    .max(4000),
});

export const resolveDisputeSchema = z.object({
  status: z.enum([
    "RESOLVED_REFUND_BRAND",
    "RESOLVED_RELEASE_CREATOR",
    "RESOLVED_SPLIT",
  ]),
  resolutionNote: z.string().trim().min(5, "Resolution note is required").max(2000),
});

export const creatorPayoutSetupSchema = z.object({
  accountHolderName: z
    .string()
    .trim()
    .min(3, "Account holder name must be at least 3 characters")
    .max(120),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{9,18}$/, "Bank account number must be 9 to 18 digits"),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code (e.g. HDFC0001234)"),
  panNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Invalid PAN format (e.g. ABCDE1234F)"),
  bankName: z.string().trim().max(100).optional().default(""),
});

export type CreatorPayoutSetupInput = z.infer<typeof creatorPayoutSetupSchema>;

export type CreateAgreementInput = z.infer<typeof createAgreementSchema>;
export type CancelAgreementInput = z.infer<typeof cancelAgreementSchema>;
export type CreatorAcceptAgreementInput = z.infer<typeof creatorAcceptAgreementSchema>;
export type SubmitDeliverableBodyInput = z.infer<typeof submitDeliverableBodySchema>;
export type RequestRevisionInput = z.infer<typeof requestRevisionSchema>;
export type ApproveProjectInput = z.infer<typeof approveProjectSchema>;
export type RaiseDisputeInput = z.infer<typeof raiseDisputeSchema>;
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;
