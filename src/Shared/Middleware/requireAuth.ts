import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../Config/env.js";

export type UserRole = "business" | "creator";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthTokenPayload;
    }
  }
}

export const AUTH_COOKIE_NAME = "Access_Token";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized. Please log in first.",
    });
  }

  try {
    const decoded = jwt.verify(token, env.ACCESS_TOKEN_KEY) as AuthTokenPayload;
    if (!decoded?.sub || !decoded?.email || !decoded?.role) {
      return res.status(401).json({
        success: false,
        error: "Invalid authentication token.",
      });
    }

    req.auth = {
      sub: decoded.sub,
      email: decoded.email,
      role: decoded.role,
    };
    return next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return res.status(401).json({
        success: false,
        error: "Session expired. Please log in again.",
        code: "TOKEN_EXPIRED",
      });
    }

    return res.status(401).json({
      success: false,
      error: "Invalid authentication token.",
      code: "INVALID_TOKEN",
    });
  }
}

export function requireRole(role: UserRole) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized. Please log in first.",
      });
    }

    if (req.auth.role !== role) {
      return res.status(403).json({
        success: false,
        error: "Forbidden. You do not have access to this workspace.",
      });
    }

    return next();
  };
}
