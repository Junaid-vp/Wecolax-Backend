import type { Server as HttpServer } from "http";
import { Server, type Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { env } from "../../Shared/Config/env.js";
import { prisma } from "../../Shared/Lib/prisma.js";
import { redis } from "../../Shared/Lib/redis.js";
import {
  AUTH_COOKIE_NAME,
  type AuthTokenPayload,
  type UserRole,
} from "../../Shared/Middleware/requireAuth.js";
import { logger } from "../../Shared/Utils/logger.js";

let io: Server | null = null;

function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function presenceKey(role: UserRole, userId: string): string {
  return `presence:${role}:${userId}`;
}

export function userRoom(role: UserRole, userId: string): string {
  return `user:${role}:${userId}`;
}

export function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}

export async function isUserOnline(role: UserRole, userId: string): Promise<boolean> {
  if (!redis.isOpen) return false;
  const count = await redis.sCard(presenceKey(role, userId));
  return count > 0;
}

export function emitToUser(
  role: UserRole,
  userId: string,
  event: string,
  payload: unknown
): void {
  io?.to(userRoom(role, userId)).emit(event, payload);
}

export function emitToConversation(
  conversationId: string,
  event: string,
  payload: unknown
): void {
  io?.to(conversationRoom(conversationId)).emit(event, payload);
}

async function updateLastSeen(role: UserRole, userId: string, now: Date) {
  try {
    if (role === "business") {
      await prisma.business.update({
        where: { id: userId },
        data: { lastSeenAt: now },
      });
    } else {
      await prisma.creator.update({
        where: { id: userId },
        data: { lastSeenAt: now },
      });
    }
  } catch (err) {
    logger.warn({ err, role, userId }, "Failed to update lastSeenAt");
  }
}

async function verifyConversationParticipant(
  conversationId: string,
  user: AuthTokenPayload
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      businessId: true,
      creatorId: true,
      status: true,
    },
  });
  if (!conv) return null;

  const isParticipant =
    (user.role === "business" && conv.businessId === user.sub) ||
    (user.role === "creator" && conv.creatorId === user.sub);

  return isParticipant ? conv : null;
}

export function initSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, "");
        if (env.allowedOrigins.includes(normalized)) {
          return callback(null, origin);
        }
        return callback(new Error("Not allowed by CORS"));
      },
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = cookies[AUTH_COOKIE_NAME];
    if (!token) {
      return next(new Error("Unauthorized"));
    }

    try {
      const decoded = jwt.verify(token, env.ACCESS_TOKEN_KEY) as AuthTokenPayload;
      if (!decoded?.sub || !decoded?.role || !decoded?.email) {
        return next(new Error("Invalid token"));
      }
      socket.data.user = decoded;
      return next();
    } catch {
      return next(new Error("Unauthorized"));
    }
  });

  io.on("connection", async (socket: Socket) => {
    const user = socket.data.user as AuthTokenPayload;
    const pKey = presenceKey(user.role, user.sub);

    await socket.join(userRoom(user.role, user.sub));

    if (redis.isOpen) {
      await redis.sAdd(pKey, socket.id);
      await redis.expire(pKey, 3600);
    }

    io?.emit("presence:update", {
      role: user.role,
      userId: user.sub,
      online: true,
      lastSeenAt: null,
    });

    socket.on("conversation:join", async (conversationId: string) => {
      if (typeof conversationId !== "string" || !conversationId) return;
      const conv = await verifyConversationParticipant(conversationId, user);
      if (!conv) return;
      await socket.join(conversationRoom(conversationId));
    });

    socket.on("conversation:leave", async (conversationId: string) => {
      if (typeof conversationId !== "string" || !conversationId) return;
      await socket.leave(conversationRoom(conversationId));
    });

    socket.on("typing:start", async (conversationId: string) => {
      if (typeof conversationId !== "string" || !conversationId) return;
      const conv = await verifyConversationParticipant(conversationId, user);
      if (!conv || conv.status !== "ACCEPTED") return;

      socket.to(conversationRoom(conversationId)).emit("typing:update", {
        conversationId,
        role: user.role,
        userId: user.sub,
        isTyping: true,
      });
    });

    socket.on("typing:stop", async (conversationId: string) => {
      if (typeof conversationId !== "string" || !conversationId) return;
      const conv = await verifyConversationParticipant(conversationId, user);
      if (!conv) return;

      socket.to(conversationRoom(conversationId)).emit("typing:update", {
        conversationId,
        role: user.role,
        userId: user.sub,
        isTyping: false,
      });
    });

    socket.on("disconnect", async () => {
      let remaining = 0;
      if (redis.isOpen) {
        await redis.sRem(pKey, socket.id);
        remaining = await redis.sCard(pKey);
      }

      if (remaining === 0) {
        const now = new Date();
        await updateLastSeen(user.role, user.sub, now);
        io?.emit("presence:update", {
          role: user.role,
          userId: user.sub,
          online: false,
          lastSeenAt: now.toISOString(),
        });
      }
    });
  });

  logger.info("Socket.IO initialized");
  return io;
}
