import { logger } from "./logger.js";
import type { AuthUser } from "../../Auth/Services/auth.service.js";

export type RegistrationResult =
  | { success: true; id: string; user: AuthUser }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> };

export function isPrismaUniqueViolation(error: unknown): boolean {
  return (
    Boolean(error) &&
    typeof error === "object" &&
    "code" in (error as Record<string, unknown>) &&
    (error as { code: string }).code === "P2002"
  );
}

export function duplicateEmailError(): RegistrationResult {
  return {
    success: false,
    error: "This email is already registered. If this is you, we'll be in touch soon!",
    fieldErrors: {
      email: ["This email is already registered."],
    },
  };
}

/**
 * Runs non-blocking side effects (emails, sheets) after registration succeeds.
 */
export function dispatchBackgroundTasks(
  context: string,
  tasks: Array<{ name: string; run: () => Promise<unknown> }>
): void {
  void Promise.allSettled(tasks.map((task) => task.run())).then((results) => {
    results.forEach((res, idx) => {
      if (res.status === "rejected") {
        logger.error(
          { err: res.reason, context, task: tasks[idx]?.name },
          "Background registration task failed"
        );
      }
    });
  });
}
