/*
 * Cell code can reach every frame on the sandbox origin and report any height, so whatever arrives is
 * held to a height the page can lay out.
 */

import * as v from 'valibot';

import {checkIsFrameMessage} from '#/frames.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {viewSizeMessageSchema} from '#/schemas/messages.ts';

/*
 * Types.
 */

/**
 * A content sized by its frame, such as one set to `100vh`, grows by the same amount each time the
 * frame grows to fit it, and would never settle. This tracks reports to catch that.
 */
export type GrowthGuard = {
  readonly height: number | undefined;
  readonly step: number | undefined;
  readonly streak: number;
  readonly reportedAt: number | undefined;
  readonly ceiling: number | undefined;
};

/*
 * Constants.
 */

const RUNAWAY_STREAK = 5;

const STEP_TOLERANCE = 1;

/**
 * A content that follows its frame answers each resize within a
 * frame or two. A slower grower, such as a log, is left alone.
 */
const RUNAWAY_GAP_MS = 100;

/**
 * A real frame reports at most once per rendered frame (about
 * 120 a second). Past this it is a flood from cell code.
 */
const MAX_REPORTS_PER_SECOND = 250;

const SECOND_MS = 1000;

/**
 * A frame's viewport snaps to whole device pixels, which can move it by up to one device pixel, and its
 * `innerWidth` then rounds to a whole CSS pixel.
 */
const INNER_WIDTH_ROUNDING_PX = 0.5;

const FRESH_GUARD: GrowthGuard = {
  height: undefined,
  step: undefined,
  streak: 0,
  reportedAt: undefined,
  ceiling: undefined
};

/**
 * `isPending` is true while a display frame is still drawing, so its height is not yet the figure's.
 * @sideEffect Listens for the window's messages until the returned removal.
 */
export function listenForFrameHeight(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onHeight: (height: number, report: {readonly isPending: boolean; readonly accessibleName?: string}) => void
): () => void {
  const state: {guard: GrowthGuard; second: {startedAt: number; count: number}} = {
    guard: FRESH_GUARD,
    second: {startedAt: 0, count: 0}
  };
  const checkIsWithinRate = (now: number): boolean => {
    if (now - state.second.startedAt >= SECOND_MS) {
      state.second = {startedAt: now, count: 0};
    }
    state.second.count += 1;
    return state.second.count <= MAX_REPORTS_PER_SECOND;
  };
  const handleMessage = (event: MessageEvent): void => {
    const isFromFrame = checkIsFrameMessage(event, frame, sandboxOrigin);
    const now = performance.now();
    if (!isFromFrame || !checkIsWithinRate(now)) {
      return;
    }
    const parsed = v.safeParse(viewSizeMessageSchema, event.data);
    if (!parsed.success || !checkIsFrameWidth(parsed.output.width, frame)) {
      return;
    }
    state.guard = computeGrowthGuard(
      state.guard,
      {height: parsed.output.height, at: now},
      window.innerHeight
    );
    onHeight(state.guard.height ?? 0, {
      isPending: parsed.output.isPending ?? false,
      accessibleName: parsed.output.accessibleName
    });
  };
  window.addEventListener('message', handleMessage);
  return () => window.removeEventListener('message', handleMessage);
}

/*
 * Helpers.
 */

/**
 * A content that grows by one same step every time the frame
 * grows is sized by the frame, so it is held to the screen height.
 */
export function computeGrowthGuard(
  guard: GrowthGuard,
  {height: reported, at}: {readonly height: number; readonly at: number},
  screenHeight: number
): GrowthGuard {
  const height = Math.ceil(Math.min(Math.max(reported, 0), MAX_FRAME_HEIGHT));
  if (guard.ceiling !== undefined) {
    return {...guard, height: Math.min(height, guard.ceiling), reportedAt: at};
  }
  const step = guard.height === undefined ? undefined : height - guard.height;
  const isQuick = guard.reportedAt !== undefined && at - guard.reportedAt <= RUNAWAY_GAP_MS;
  const isSameStep =
    step !== undefined &&
    step > 0 &&
    guard.step !== undefined &&
    Math.abs(step - guard.step) <= STEP_TOLERANCE;
  const streak = isQuick && isSameStep ? guard.streak + 1 : 0;
  if (streak + 1 < RUNAWAY_STREAK) {
    return {height, step, streak, reportedAt: at, ceiling: undefined};
  }
  const ceiling = Math.max(screenHeight, guard.height ?? 0);
  return {height: Math.min(height, ceiling), step, streak, reportedAt: at, ceiling};
}

/**
 * Whether a frame's reported viewport width is the width it has now, within the browser's rounding, so
 * a height measured at an earlier width is never taken. A frame 465.4 px wide at a device pixel ratio
 * of 2 reports 466, while its `clientWidth` is 465.
 */
function checkIsFrameWidth(reported: number, frame: HTMLIFrameElement): boolean {
  const width = Number.parseFloat(getComputedStyle(frame).width);
  const tolerance = INNER_WIDTH_ROUNDING_PX + 1 / window.devicePixelRatio;
  return Math.abs(reported - width) <= tolerance;
}
