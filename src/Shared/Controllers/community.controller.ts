import type { Request, Response } from "express";
import { prisma } from "../Lib/prisma.js";
import { COMMUNITY_BASELINE } from "../Utils/constants.js";
import { logger } from "../Utils/logger.js";

export async function getCommunityStatsController(_req: Request, res: Response) {
  try {
    const [creatorDbCount, businessDbCount] = await Promise.all([
      prisma.creator.count(),
      prisma.business.count(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        creatorCount: COMMUNITY_BASELINE.creators + creatorDbCount,
        businessCount: COMMUNITY_BASELINE.businesses + businessDbCount,
      },
    });
  } catch (err) {
    logger.warn({ err }, "Could not fetch live community counts; returning baseline");
    return res.status(200).json({
      success: true,
      data: {
        creatorCount: COMMUNITY_BASELINE.creators,
        businessCount: COMMUNITY_BASELINE.businesses,
      },
    });
  }
}
