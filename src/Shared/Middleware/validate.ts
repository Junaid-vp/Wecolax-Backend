import type { Request, Response, NextFunction } from "express";
import type { ZodType } from "zod";

/**
 * Validates `req.body` against a Zod schema and normalizes field errors
 * before passing the parsed payload to the controller.
 */
export function validate<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const path = issue.path.join(".") || "form";
        if (!fieldErrors[path]) fieldErrors[path] = [];
        fieldErrors[path].push(issue.message);
      }

      return res.status(400).json({
        success: false,
        error: "Please fix the errors below.",
        fieldErrors,
      });
    }

    req.body = result.data;
    next();
  };
}
