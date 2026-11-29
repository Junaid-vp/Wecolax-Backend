import { env } from "../Config/env.js";
import { logger } from "../Utils/logger.js";

export async function verifyTurnstileToken(token: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) {
    logger.error("TURNSTILE_SECRET_KEY is not configured");
    return false;
  }

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `secret=${encodeURIComponent(env.TURNSTILE_SECRET_KEY)}&response=${encodeURIComponent(token)}`,
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      logger.warn({ status: res.status }, "Turnstile siteverify returned non-OK status");
      return false;
    }

    const data = (await res.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch (err) {
    logger.error({ err }, "Failed to verify Turnstile token");
    return false;
  }
}
