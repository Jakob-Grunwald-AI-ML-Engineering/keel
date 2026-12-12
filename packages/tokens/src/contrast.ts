// The one role-pair contrast table (7 / 4.5 / 3), the same for every theme, and its report.
import { InvariantError } from "@keel-kit/result/invariant";
import { contrastRatio, type Hex } from "./maths.ts";
import { isMember } from "./record.ts";
import type { Tokens } from "./resolve.ts";
import {
  COLOR_ROLES,
  type ColorRole,
  STATUS_PARTS,
  STATUS_TONES,
  type StatusPart,
  type StatusTone,
} from "./vocabulary.ts";

/** A colour in a token set: a colour role, or a status tone's part such as `danger.ink`. */
export type ColorRef = ColorRole | `${StatusTone}.${StatusPart}`;

/** A WCAG 2.x floor: 7 for primary text, 4.5 for other text, 3 for marks and focus. */
export interface ContrastFloor {
  readonly fg: ColorRef;
  readonly bg: ColorRef;
  readonly min: 3 | 4.5 | 7;
}

const TEXT_GROUNDS = ["bg", "bg-raised", "bg-elevated", "bg-inset"] as const;

export const CONTRAST_FLOORS: readonly ContrastFloor[] = [
  { fg: "fg", bg: "bg", min: 7 },
  { fg: "fg", bg: "bg-raised", min: 7 },
  { fg: "fg", bg: "bg-elevated", min: 7 },
  { fg: "fg", bg: "bg-inset", min: 4.5 },
  ...TEXT_GROUNDS.map((bg): ContrastFloor => ({ fg: "fg-muted", bg, min: 4.5 })),
  { fg: "fg-subtle", bg: "bg", min: 3 },
  { fg: "fg-subtle", bg: "bg-raised", min: 3 },
  { fg: "accent", bg: "bg", min: 4.5 },
  { fg: "accent", bg: "bg-raised", min: 4.5 },
  { fg: "accent-ink", bg: "accent-fill", min: 4.5 },
  { fg: "fg", bg: "accent-soft", min: 4.5 },
  { fg: "fg", bg: "selection", min: 4.5 },
  { fg: "focus", bg: "bg", min: 3 },
  ...STATUS_TONES.flatMap((tone): ContrastFloor[] => [
    { fg: `${tone}.fg`, bg: "bg", min: 4.5 },
    { fg: `${tone}.fg`, bg: `${tone}.soft`, min: 4.5 },
    { fg: `${tone}.ink`, bg: `${tone}.fill`, min: 4.5 },
  ]),
];

/** The colour a reference names in a token set. */
export function colorOf(t: Pick<Tokens, "color" | "status">, ref: ColorRef): Hex {
  if (isMember(COLOR_ROLES, ref)) return t.color[ref];
  const [tone = "", part = ""] = ref.split(".");
  if (isMember(STATUS_TONES, tone) && isMember(STATUS_PARTS, part)) return t.status[tone][part];
  throw new InvariantError(`not a colour reference: ${JSON.stringify(ref)}`);
}

export interface ContrastResult {
  readonly floor: ContrastFloor;
  readonly ratio: number;
  readonly pass: boolean;
}

/** Every floor of the table measured on one token set, in table order. */
export function contrastReport(t: Tokens): readonly ContrastResult[] {
  return CONTRAST_FLOORS.map((floor) => {
    const ratio = contrastRatio(colorOf(t, floor.fg), colorOf(t, floor.bg));
    return { floor, ratio, pass: ratio >= floor.min };
  });
}
