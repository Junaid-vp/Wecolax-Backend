import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "../../Shared/Middleware/requireAuth.js";
import { validate } from "../../Shared/Middleware/validate.js";
import {
  adminListDisputesController,
  adminResolveDisputeController,
  approveProjectController,
  cancelAgreementController,
  completeDemoPaymentController,
  createAgreementController,
  createPaymentOrderController,
  creatorAcceptAgreementController,
  getConversationAgreementController,
  getCreatorPayoutController,
  getDashboardSummaryController,
  getProjectController,
  getTermsController,
  listProjectsController,
  openReviewViewerController,
  raiseDisputeController,
  releaseProjectPayoutController,
  renewReviewLinkController,
  requestRevisionController,
  requireAdminSecret,
  setupCreatorPayoutController,
  streamVaultMediaController,
  submitDeliverableController,
  verifyRazorpayPaymentController,
} from "../Controller/project.controller.js";
import { vaultUpload } from "../Utils/vaultCrypto.js";
import {
  approveProjectSchema,
  cancelAgreementSchema,
  createAgreementSchema,
  createPaymentOrderSchema,
  creatorAcceptAgreementSchema,
  creatorPayoutSetupSchema,
  demoCompletePaymentSchema,
  raiseDisputeSchema,
  requestRevisionSchema,
  resolveDisputeSchema,
  verifyRazorpayPaymentSchema,
} from "../Validator/project.validator.js";

function handleVaultUpload(req: Request, res: Response, next: NextFunction) {
  vaultUpload.array("files", 5)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Each uploaded vault file must be 50 MB or smaller (use https:// Drive/Figma/Cloud links for larger 4K files)."
          : err.message;
      return res.status(400).json({ success: false, error: msg });
    }
    if (err instanceof Error) {
      return res.status(400).json({ success: false, error: err.message });
    }
    return next();
  });
}

export const agreementRouter = Router();
agreementRouter.get(
  "/conversation/:conversationId",
  requireAuth,
  getConversationAgreementController
);
agreementRouter.post(
  "/",
  requireAuth,
  requireRole("business"),
  validate(createAgreementSchema),
  createAgreementController
);
agreementRouter.post(
  "/:id/creator-accept",
  requireAuth,
  requireRole("creator"),
  validate(creatorAcceptAgreementSchema),
  creatorAcceptAgreementController
);
agreementRouter.post(
  "/:id/cancel",
  requireAuth,
  validate(cancelAgreementSchema),
  cancelAgreementController
);

export const paymentRouter = Router();
paymentRouter.post(
  "/create-order",
  requireAuth,
  requireRole("business"),
  validate(createPaymentOrderSchema),
  createPaymentOrderController
);
paymentRouter.post(
  "/verify",
  requireAuth,
  requireRole("business"),
  validate(verifyRazorpayPaymentSchema),
  verifyRazorpayPaymentController
);
paymentRouter.post(
  "/demo-complete",
  requireAuth,
  requireRole("business"),
  validate(demoCompletePaymentSchema),
  completeDemoPaymentController
);
paymentRouter.get(
  "/creator-payout",
  requireAuth,
  requireRole("creator"),
  getCreatorPayoutController
);
paymentRouter.post(
  "/creator-payout",
  requireAuth,
  requireRole("creator"),
  validate(creatorPayoutSetupSchema),
  setupCreatorPayoutController
);

export const projectRouter = Router();
projectRouter.get("/terms", requireAuth, getTermsController);
projectRouter.get("/dashboard-summary", requireAuth, getDashboardSummaryController);
projectRouter.get("/", requireAuth, listProjectsController);
projectRouter.get(
  "/review/:deliverableId",
  requireAuth,
  openReviewViewerController
);
projectRouter.get(
  "/review-media/:token/:fileIndex",
  requireAuth,
  streamVaultMediaController
);
projectRouter.get("/:id", requireAuth, getProjectController);
projectRouter.post(
  "/:id/deliver",
  requireAuth,
  requireRole("creator"),
  handleVaultUpload,
  submitDeliverableController
);
projectRouter.post("/:id/renew-review", requireAuth, renewReviewLinkController);
projectRouter.post(
  "/:id/request-revision",
  requireAuth,
  requireRole("business"),
  validate(requestRevisionSchema),
  requestRevisionController
);
projectRouter.post(
  "/:id/approve",
  requireAuth,
  requireRole("business"),
  validate(approveProjectSchema),
  approveProjectController
);
projectRouter.post(
  "/:id/release-payout",
  requireAuth,
  releaseProjectPayoutController
);
projectRouter.post(
  "/:id/dispute",
  requireAuth,
  validate(raiseDisputeSchema),
  raiseDisputeController
);

export const adminDisputeRouter = Router();
adminDisputeRouter.get("/", requireAdminSecret, adminListDisputesController);
adminDisputeRouter.post(
  "/:id/resolve",
  requireAdminSecret,
  validate(resolveDisputeSchema),
  adminResolveDisputeController
);
