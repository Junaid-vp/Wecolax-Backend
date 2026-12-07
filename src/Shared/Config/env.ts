import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3005),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.string().default("info"),
  TRUST_PROXY: z.string().default("0"),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
  RESEND_FROM_EMAIL: z.string().default("contact@wecolax.com"),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional().default(""),
  GOOGLE_PRIVATE_KEY: z.string().optional().default(""),
  GOOGLE_PRIVATE_KEY_BASE64: z.string().optional().default(""),
  GOOGLE_SHEET_ID: z.string().optional().default(""),
  ACCESS_TOKEN_KEY: z.string().min(16, "ACCESS_TOKEN_KEY must be at least 16 characters"),
  ACCESS_TOKEN_EXPIRES_IN: z.string().default("7d"),
  PAYMENT_MODE: z.enum(["razorpay", "demo"]).optional(),
  RAZORPAY_KEY_ID: z.string().optional().default(""),
  RAZORPAY_KEY_SECRET: z.string().optional().default(""),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(""),
  VAULT_ENCRYPTION_KEY: z.string().optional().default(""),
  ADMIN_API_SECRET: z.string().optional().default(""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const hasRazorpayKeys = Boolean(
  parsed.data.RAZORPAY_KEY_ID && parsed.data.RAZORPAY_KEY_SECRET
);
const resolvedPaymentMode: "razorpay" | "demo" =
  parsed.data.PAYMENT_MODE ?? (hasRazorpayKeys ? "razorpay" : "demo");

export const env = {
  ...parsed.data,
  PAYMENT_MODE: resolvedPaymentMode,
  allowedOrigins: parsed.data.FRONTEND_URL.split(",")
    .map((url) => url.trim().replace(/\/$/, ""))
    .filter(Boolean),
};
