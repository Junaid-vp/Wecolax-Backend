import { randomInt } from "crypto";
import { redis } from "../Lib/redis.js";
import { OTP_TTL_SECONDS } from "../Utils/constants.js";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function otpKey(email: string): string {
  return `otp:${normalizeEmail(email)}`;
}

/**
 * Generates a cryptographically secure 6-digit OTP string.
 */
export function generateOtp(): string {
  return randomInt(100000, 1000000).toString();
}

export async function storeOtp(email: string, code: string): Promise<void> {
  await redis.set(otpKey(email), code, { EX: OTP_TTL_SECONDS });
}

export async function verifyOtp(email: string, code: string): Promise<boolean> {
  const key = otpKey(email);
  const storedCode = await redis.get(key);

  if (storedCode !== null && storedCode === String(code).trim()) {
    await redis.del(key);
    return true;
  }

  return false;
}
