import {afterEach, expect, test, vi} from 'vite-plus/test';

import {FRAME_PING_MS, FRAME_SILENCE_MS, watchFrameLiveness} from '#/frameLiveness.ts';

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('answered pings keep a running frame alive and the last completion stops watching', () => {
  vi.useFakeTimers();
  const lost = vi.fn();
  const ping = vi.fn();
  const watch = watchFrameLiveness(ping, lost);
  watch.start('one', 1);
  for (let elapsed = 0; elapsed < 3 * FRAME_SILENCE_MS; elapsed += FRAME_PING_MS) {
    vi.advanceTimersByTime(FRAME_PING_MS);
    watch.answer();
  }
  expect(lost).not.toHaveBeenCalled();
  watch.end('one', 1);
  ping.mockClear();
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  expect(ping).not.toHaveBeenCalled();
});

test('silence loses only current executing bodies, once', () => {
  vi.useFakeTimers();
  const lost = vi.fn();
  const watch = watchFrameLiveness(() => undefined, lost);
  watch.start('done', 1);
  watch.start('lost', 2);
  watch.end('done', 1);
  watch.end('lost', 1);
  vi.advanceTimersByTime(FRAME_SILENCE_MS);
  expect(lost).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  expect(lost.mock.calls).toEqual([[['lost']]]);
  watch.start('later', 3);
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  expect(lost).toHaveBeenCalledTimes(1);
});

test('a delayed first timer counts silence from the ping, not from the body start', () => {
  vi.useFakeTimers();
  const lost = vi.fn();
  const watch = watchFrameLiveness(() => undefined, lost);
  watch.start('one', 1);
  vi.setSystemTime(Date.now() + 10 * FRAME_SILENCE_MS);
  vi.advanceTimersByTime(FRAME_PING_MS);
  expect(lost).not.toHaveBeenCalled();
  watch.answer();
  watch.stop();
});

test('a hidden tab suspends silence and resumes with a fresh ping', () => {
  vi.useFakeTimers();
  const lost = vi.fn();
  const watch = watchFrameLiveness(() => undefined, lost);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  watch.start('one', 1);
  vi.advanceTimersByTime(FRAME_PING_MS);
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(FRAME_PING_MS);
  expect(lost).not.toHaveBeenCalled();
  watch.answer();
  watch.stop();
});

test('retired work and disposal cancel outstanding silence', () => {
  vi.useFakeTimers();
  const lost = vi.fn();
  const watch = watchFrameLiveness(() => undefined, lost);
  watch.start('retired', 1);
  watch.retain(() => false);
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  expect(lost).not.toHaveBeenCalled();
  watch.start('disposed', 2);
  watch.stop();
  vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
  expect(lost).not.toHaveBeenCalled();
});
