// The only Logger fake in keel: records lines in memory, shaped like the pino adapter's lines.

import type { Fields, Level, Logger } from "../index.ts";
import { lineFields, loggerOver } from "../lines.ts";
import { createRedactor, type Redactor } from "../redact.ts";

/** One recorded line: level, event and the merged context, child bindings and fields. */
export type LogLine = { level: Level; event: string } & Fields;

const NO_CONTEXT = (): Readonly<Fields> => ({});

/**
 * A Logger that appends every line, at every level, to `lines`, shared by all its children. Lines are
 * built as in the pino adapter: `context()` (pass `logContext` from ./pino to see withLogContext
 * fields; none by default), then bindings and fields, reserved names moved under `field.<name>`, `err`
 * serialised, everything through the Redactor (without one, the credential shapes apply). A test sees
 * what production would write, minus time, service and commit.
 */
export function memoryLogger(o?: {
  redact?: Redactor;
  context?: () => Readonly<Fields>;
}): Logger & {
  lines: ReadonlyArray<LogLine>;
} {
  const redact = o?.redact ?? createRedactor();
  const context = o?.context ?? NO_CONTEXT;
  const lines: LogLine[] = [];
  const logger = loggerOver((level, event, fields) => {
    lines.push({ ...lineFields(redact, context(), fields), level, event: redact.text(event) });
  });
  return { ...logger, lines };
}
