import type { Request, Response, NextFunction } from "express";
import { logger } from "../Utils/logger.js";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({
    success: false,
    error: "Route not found.",
  });
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  logger.error({ err }, "Unhandled server error");

  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({
      success: false,
      error: "Origin not allowed by CORS.",
    });
  }

  if (err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({
      success: false,
      error: "Invalid request body.",
    });
  }

  return res.status(500).json({
    success: false,
    error: "Something went wrong. Please try again.",
  });
}
