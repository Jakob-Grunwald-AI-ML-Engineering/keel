import { z } from "zod";
import type { FailureBase } from "./index.ts";

/** The only HTTP error envelope. */
export interface ErrorBody {
  /** The failure kind. */
  readonly error: string;
  readonly message?: string;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly field?: string;
}

export const ErrorBody: z.ZodType<ErrorBody> = z.object({
  error: z.string().min(1),
  message: z.string().exactOptional(),
  requestId: z.string().exactOptional(),
  retryAfterSeconds: z.number().int().nonnegative().exactOptional(),
  field: z.string().exactOptional(),
});

export interface ErrorBodyOptions {
  readonly requestId?: string;
}

/**
 * kind becomes error. retryAfterSeconds (a finite number, rounded up to whole seconds) and field (a
 * string) are lifted from the payload when present; no other payload field and never the cause.
 */
export function toErrorBody(failure: FailureBase, o?: ErrorBodyOptions): ErrorBody {
  const retry: unknown = Reflect.get(failure, "retryAfterSeconds");
  const field: unknown = Reflect.get(failure, "field");
  return {
    error: failure.kind,
    message: failure.message,
    ...(o?.requestId === undefined ? {} : { requestId: o.requestId }),
    ...(typeof retry === "number" && Number.isFinite(retry)
      ? { retryAfterSeconds: Math.max(0, Math.ceil(retry)) }
      : {}),
    ...(typeof field === "string" ? { field } : {}),
  };
}
