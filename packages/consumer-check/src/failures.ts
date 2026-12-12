import { defineFailures, type FailureOf, type Failures } from "@keel-kit/result";
import { z } from "zod";

/** Why checkConsumer could not judge a repository at all. A rule broken inside a readable file is a finding instead. */
export const ConsumerCheckFailures: Failures<{
  missing_manifest: { path: string };
  unreadable: { path: string; reason: string };
  invalid_config: { path: string; issues: string[] };
}> = defineFailures({
  missing_manifest: z.object({ path: z.string() }),
  unreadable: z.object({ path: z.string(), reason: z.string() }),
  invalid_config: z.object({ path: z.string(), issues: z.array(z.string()) }),
});
export type ConsumerCheckFailure = FailureOf<typeof ConsumerCheckFailures>;
