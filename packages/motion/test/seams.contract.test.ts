import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { fakeScheduler } from "../src/testing/frame-scheduler.ts";
import { recordingHaptics } from "../src/testing/haptics.ts";
import { describeFrameSchedulerConformance, describeHapticsConformance } from "../src/testing.ts";

describeFrameSchedulerConformance(
  () => {
    const scheduler = fakeScheduler({ now: 1000 });
    return { scheduler, nextFrame: async () => scheduler.advance(16) };
  },
  vitestApi,
  { label: "fakeScheduler" },
);

describeHapticsConformance(() => recordingHaptics(), vitestApi, { label: "recordingHaptics" });
