// The adoption file, .keel/adoption.json: one entry per keel package a repository has planned,
// adopted or declined. Reporting across repositories is a search over these files.

import { z } from "zod";

export const ADOPTION_FILE = ".keel/adoption.json";

export const ADOPTION_STATUS = ["planned", "adopted", "declined"] as const;
export type AdoptionStatus = (typeof ADOPTION_STATUS)[number];

export interface AdoptionEntry {
  /** The full package name, for example "@keel-kit/result". */
  readonly package: string;
  readonly status: AdoptionStatus;
  /** Where the work is tracked, for example an issue URL. */
  readonly issue?: string;
  /** Why; required when declined. */
  readonly reason?: string;
}

const entrySchema = z
  .strictObject({
    package: z.string().regex(/^@[^/\s]+\/[^/\s]+$/, "a scoped package name"),
    status: z.enum(ADOPTION_STATUS),
    issue: z.string().min(1).exactOptional(),
    reason: z.string().trim().min(1).exactOptional(),
  })
  .refine((e) => e.status !== "declined" || e.reason !== undefined, {
    message: "a declined package needs a reason",
    path: ["reason"],
  });

/** The whole file: an array of entries, each package at most once. */
export const adoptionSchema: z.ZodType<readonly AdoptionEntry[]> = z
  .array(entrySchema)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    entries.forEach((e, i) => {
      if (seen.has(e.package)) {
        ctx.addIssue({
          code: "custom",
          message: `${e.package} is listed twice`,
          path: [i, "package"],
        });
      }
      seen.add(e.package);
    });
  });
