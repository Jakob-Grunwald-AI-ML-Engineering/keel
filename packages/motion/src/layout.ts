// The neutral layout maths renderers draw from: a sheet's frame, a swipe row's actions, a morph's
// stretch, content paint and hand-off, and the control lenses. Plain numbers in, plain numbers out.
// The tables they read are in the root's calibration.

export {
  chipSelectFrame,
  type SegmentFrame,
  type SegmentFrameInput,
  segmentFrame,
  switchStretch,
} from "./lens.ts";
export {
  type ContentPaint,
  contentPaint,
  morphHandoffOpacity,
  type Stretch,
  stretchMatrix,
  stretchTarget,
} from "./morph-paint.ts";
export {
  detentFrame,
  detentTop,
  floatGap,
  largeTop,
  mediumTop,
  SHEET_DETENTS,
  type SheetDetent,
  type SheetDetentTops,
  type SheetFrame,
  type SheetViewport,
  scrimFor,
} from "./sheet-frame.ts";
export {
  SWIPE_ACTION_SHAPES,
  type SwipeActionPlacement,
  type SwipeActionShape,
  swipeActionLayout,
  swipeActionSize,
  swipeBlockLayout,
  swipeBlockRest,
  swipeRest,
} from "./swipe-actions.ts";
