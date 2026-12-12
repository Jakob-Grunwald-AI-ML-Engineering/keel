// ./invariant: the error for bugs, alone. This module imports nothing, so a package whose maths must stay
// free of zod can throw the one error keel code throws.

// A registry symbol, so two copies of this module recognise each other's errors.
const invariantMark: unique symbol = Symbol.for("result.InvariantError");

/** The only error keel code throws, and only for bugs. */
export class InvariantError extends Error {
  override readonly name = "InvariantError" as const;
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    Object.defineProperty(this, invariantMark, { value: true });
  }
}

/** True for an InvariantError from any copy of this module; instanceof is not enough. */
export function isInvariantError(e: unknown): e is InvariantError {
  return typeof e === "object" && e !== null && Reflect.get(e, invariantMark) === true;
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvariantError(message);
}

/** Closes an exhaustive switch; reaching it at run time is a bug. */
export function assertNever(value: never, context?: string): never {
  const where = context === undefined ? "" : ` in ${context}`;
  throw new InvariantError(`unexpected value${where}: ${describe(value)}`);
}

function describe(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
