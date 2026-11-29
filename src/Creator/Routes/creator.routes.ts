import { Router } from "express";
import { registerCreatorController } from "../Controller/creator.controller.js";
import { registrationLimiter } from "../../Shared/Middleware/rateLimit.js";
import { validate } from "../../Shared/Middleware/validate.js";
import { creatorRegistrationSchema } from "../Validator/creator.validator.js";

const router = Router();

router.post(
  "/register",
  registrationLimiter,
  validate(creatorRegistrationSchema),
  registerCreatorController
);

export default router;
