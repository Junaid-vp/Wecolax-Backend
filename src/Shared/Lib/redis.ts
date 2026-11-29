import { createClient } from "redis";
import { env } from "../Config/env.js";
import { logger } from "../Utils/logger.js";

export const redis = createClient({
  url: env.REDIS_URL,
});

redis.on("error", (err) => {
  logger.error({ err }, "Redis client error");
});

export async function startRedisServer(): Promise<void> {
  if (redis.isOpen) return;
  try {
    await redis.connect();
    logger.info("Local Redis connected");
  } catch (err) {
    logger.error({ err }, "Failed to connect to local Redis");
  }
}

export async function disconnectRedis(): Promise<void> {
  if (!redis.isOpen) return;
  await redis.quit();
}
