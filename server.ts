import { createServer } from "http";
import express, { type Application } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./src/Shared/Config/env.js";
import { logger } from "./src/Shared/Utils/logger.js";
import { connectDatabase, disconnectDatabase, prisma } from "./src/Shared/Lib/prisma.js";
import { disconnectRedis, redis, startRedisServer } from "./src/Shared/Lib/redis.js";
import { errorHandler, notFoundHandler } from "./src/Shared/Middleware/errorHandler.js";
import otpRoutes from "./src/Shared/Routes/otp.routes.js";
import communityRoutes from "./src/Shared/Routes/community.routes.js";
import authRoutes from "./src/Auth/Routes/auth.routes.js";
import businessRoutes from "./src/Business/Routes/business.routes.js";
import creatorRoutes from "./src/Creator/Routes/creator.routes.js";
import requirementRoutes from "./src/Requirement/Routes/requirement.routes.js";
import chatRoutes from "./src/Chat/Routes/chat.routes.js";
import {
  adminDisputeRouter,
  agreementRouter,
  paymentRouter,
  projectRouter,
} from "./src/Project/Routes/project.routes.js";
import {
  professionalsRouter,
  reviewRouter,
} from "./src/Review/Routes/review.routes.js";
import { razorpayWebhookController } from "./src/Project/Controller/project.controller.js";
import { initSocketServer } from "./src/Chat/Socket/socketHandler.js";

const app: Application = express();
const httpServer = createServer(app);

if (env.TRUST_PROXY !== "0") {
  app.set("trust proxy", env.TRUST_PROXY === "true" ? true : Number(env.TRUST_PROXY) || 1);
}

app.use(pinoHttp({ logger }));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, "");
      if (env.allowedOrigins.includes(normalized)) {
        return callback(null, origin);
      }
      logger.warn({ origin: normalized }, "CORS request blocked");
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
// Raw-body Razorpay webhook route must be mounted before express.json() for HMAC verification
app.post(
  "/api/payments/razorpay/webhook",
  express.raw({ type: "application/json" }),
  razorpayWebhookController
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ limit: "1mb", extended: true }));
app.use(cookieParser());

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const redisOk = redis.isOpen ? (await redis.ping()) === "PONG" : false;
    res.status(200).json({
      status: "ok",
      database: "connected",
      redis: redisOk ? "connected" : "disconnected",
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: "degraded",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

// Domain & Shared Routes
app.use("/api/auth", authRoutes);
app.use("/api/otp", otpRoutes);
app.use("/api/community", communityRoutes);
app.use("/api/business", businessRoutes);
app.use("/api/creator", creatorRoutes);
app.use("/api/requirements", requirementRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/agreements", agreementRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/projects", projectRouter);
app.use("/api/admin/disputes", adminDisputeRouter);
app.use("/api/reviews", reviewRouter);
app.use("/api/professionals", professionalsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

initSocketServer(httpServer);

httpServer.listen(env.PORT, async () => {
  logger.info({ port: env.PORT, allowedOrigins: env.allowedOrigins }, "Wecolax-Backend listening");
  await startRedisServer();
  try {
    await connectDatabase();
  } catch (err) {
    logger.error({ err }, "Failed to connect to local PostgreSQL");
  }
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down server gracefully");
  httpServer.close(async () => {
    await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
