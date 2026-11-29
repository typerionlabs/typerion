import {expect, test} from 'vitest';

import type {NotebookVersionReason} from '#/types/host.ts';
import {AUTOMATIC_VERSION_INTERVAL_MS, checkShouldCaptureVersion} from '#/versionCapture.ts';

/*
 * Constants.
 */

const LAST = {capturedAt: 1_000, text: 'A'};
const REASONS: readonly NotebookVersionReason[] = [
  'automatic',
  'before-revert',
  'revert',
  'conflict',
  'other-writer'
];

/*
 * Tests.
 */

test('automatic capture starts on the first saved edit and respects the exact interval', () => {
  expect(checkShouldCaptureVersion({last: undefined, now: 0, reason: 'automatic', text: 'A'})).toBe(true);
  expect(
    checkShouldCaptureVersion({
      last: LAST,
      now: LAST.capturedAt + AUTOMATIC_VERSION_INTERVAL_MS - 1,
      reason: 'automatic',
      text: 'B'
    })
  ).toBe(false);
  expect(
    checkShouldCaptureVersion({
      last: LAST,
      now: LAST.capturedAt + AUTOMATIC_VERSION_INTERVAL_MS,
      reason: 'automatic',
      text: 'B'
    })
  ).toBe(true);
  expect(
    checkShouldCaptureVersion({last: LAST, now: LAST.capturedAt - 1, reason: 'automatic', text: 'B'})
  ).toBe(false);
});

test.each(REASONS)('%s never repeats the preceding source', reason => {
  expect(
    checkShouldCaptureVersion({
      last: LAST,
      now: LAST.capturedAt + AUTOMATIC_VERSION_INTERVAL_MS,
      reason,
      text: 'A'
    })
  ).toBe(false);
});

test.each(REASONS.filter(reason => reason !== 'automatic'))('%s bypasses the automatic interval', reason => {
  expect(checkShouldCaptureVersion({last: LAST, now: LAST.capturedAt, reason, text: 'B'})).toBe(true);
});
