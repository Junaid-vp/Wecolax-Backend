import { Router } from "express";
import { getCommunityStatsController } from "../Controllers/community.controller.js";

const router = Router();

router.get("/stats", getCommunityStatsController);

export default router;
