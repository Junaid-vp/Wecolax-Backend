import pino from "pino";
import { env } from "../Config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  base: {
    service: "wecolax-backend",
  },
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie"],
    censor: "[REDACTED]",
  },
});
