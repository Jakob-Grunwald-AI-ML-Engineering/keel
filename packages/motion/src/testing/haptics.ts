import type { HapticKind, Haptics } from "../seams.ts";

export interface RecordingHaptics extends Haptics {
  /** Every kind played, in order. */
  readonly played: readonly HapticKind[];
}

/** Haptics that record what was played instead of playing it. */
export function recordingHaptics(): RecordingHaptics {
  const played: HapticKind[] = [];
  return {
    played,
    play(kind) {
      played.push(kind);
    },
  };
}
